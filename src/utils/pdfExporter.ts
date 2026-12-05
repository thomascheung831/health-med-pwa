import { AppSettings, BloodPressureRecord, Medication } from '../types/health';
import {
  classifyBP,
  formatDateHK,
  formatDateTimeHK,
  toLocalDateKey,
} from './healthHelpers';

/**
 * 將一個或多個 JPEG Data URL（Canvas 繪製嘅 A4 頁面）封裝為標準 PDF Uint8Array（零外部依賴、100% 離線可用、完美支援繁體中文）
 */
function buildPdfFromJpegPages(jpegPages: Array<{ dataUrl: string; width: number; height: number }>): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let byteOffset = 0;

  const pushStr = (s: string) => {
    const b = encoder.encode(s);
    chunks.push(b);
    byteOffset += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteOffset += b.length;
  };

  const base64ToBytes = (dataUrl: string): Uint8Array => {
    const b64 = dataUrl.split(',')[1] || '';
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      arr[i] = bin.charCodeAt(i);
    }
    return arr;
  };

  // A4 size in PDF points (72 dpi): 595.28 x 841.89
  const pageW = 595.28;
  const pageH = 841.89;

  // Object numbering:
  // 1: Catalog
  // 2: Pages
  // For each page i (0..N-1):
  //   pageObj = 3 + i * 3
  //   contentObj = 4 + i * 3
  //   imageObj = 5 + i * 3
  const totalObjects = 2 + jpegPages.length * 3;
  const offsets: number[] = new Array(totalObjects + 1).fill(0);

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // 1: Catalog
  offsets[1] = byteOffset;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2: Pages
  const kidsRefs = jpegPages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  offsets[2] = byteOffset;
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${kidsRefs}] /Count ${jpegPages.length} >>\nendobj\n`);

  jpegPages.forEach((page, i) => {
    const pageObj = 3 + i * 3;
    const contentObj = 4 + i * 3;
    const imageObj = 5 + i * 3;
    const imgBytes = base64ToBytes(page.dataUrl);

    // Page object
    offsets[pageObj] = byteOffset;
    pushStr(
      `${pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(
        2
      )}] /Resources << /XObject << /Im${i} ${imageObj} 0 R >> >> /Contents ${contentObj} 0 R >>\nendobj\n`
    );

    // Content stream drawing image full-page
    const streamCmd = `q\n${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm\n/Im${i} Do\nQ\n`;
    offsets[contentObj] = byteOffset;
    pushStr(
      `${contentObj} 0 obj\n<< /Length ${streamCmd.length} >>\nstream\n${streamCmd}endstream\nendobj\n`
    );

    // Image XObject (DCTDecode JPEG)
    offsets[imageObj] = byteOffset;
    pushStr(
      `${imageObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`
    );
    pushBytes(imgBytes);
    pushStr('\nendstream\nendobj\n');
  });

  // Cross-reference table
  const xrefOffset = byteOffset;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjects; id++) {
    pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  );

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/**
 * 繪製清晰繁體中文 A4 血壓數據 PDF，並於手機支援直接分享至 WhatsApp／其他 App，電腦則自動下載 PDF
 */
export async function exportBloodPressurePDF(params: {
  rangeLabel: string;
  bpRecords: BloodPressureRecord[];
  medications: Medication[];
  settings: AppSettings;
}): Promise<'shared' | 'downloaded'> {
  const { rangeLabel, bpRecords, medications, settings } = params;
  const sortedBP = [...bpRecords].sort(
    (a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime()
  );
  const activeMeds = medications.filter((m) => m.active);

  const avgSys = sortedBP.length
    ? Math.round(sortedBP.reduce((s, r) => s + r.systolic, 0) / sortedBP.length)
    : 0;
  const avgDia = sortedBP.length
    ? Math.round(sortedBP.reduce((s, r) => s + r.diastolic, 0) / sortedBP.length)
    : 0;
  const avgPulse = sortedBP.length
    ? Math.round(sortedBP.reduce((s, r) => s + r.pulse, 0) / sortedBP.length)
    : 0;
  const maxSys = sortedBP.length ? Math.max(...sortedBP.map((r) => r.systolic)) : 0;
  const minSys = sortedBP.length ? Math.min(...sortedBP.map((r) => r.systolic)) : 0;
  const highCount = sortedBP.filter((r) => r.systolic >= 140 || r.diastolic >= 90).length;

  // High-res A4 canvas (1240 x 1754 px ≈ 150 DPI)
  const W = 1240;
  const H = 1754;
  const PAD = 72;
  const FONT = '"PingFang HK", "Noto Sans TC", "Microsoft JhengHei", sans-serif';

  const pages: Array<{ dataUrl: string; width: number; height: number }> = [];

  const createCanvas = () => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    return { canvas, ctx };
  };

  let { canvas, ctx } = createCanvas();
  let y = PAD;

  const finalizePage = () => {
    // Footer
    ctx.fillStyle = '#64748B';
    ctx.font = `500 20px ${FONT}`;
    ctx.fillText(
      `安心健康簿 · 血壓數據報告（第 ${pages.length + 1} 頁）`,
      PAD,
      H - 42
    );
    pages.push({
      dataUrl: canvas.toDataURL('image/jpeg', 0.92),
      width: W,
      height: H,
    });
  };

  const ensureSpace = (needed: number) => {
    if (y + needed > H - 90) {
      finalizePage();
      const next = createCanvas();
      canvas = next.canvas;
      ctx = next.ctx;
      y = PAD;
    }
  };

  // Header Banner
  ctx.fillStyle = '#0F766E';
  ctx.fillRect(0, 0, W, 168);
  ctx.fillStyle = '#CCFBF1';
  ctx.font = `700 24px ${FONT}`;
  ctx.fillText('安心健康簿 · 血壓數據報告', PAD, 58);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 42px ${FONT}`;
  const titleText = settings.userName ? `${settings.userName} 嘅血壓數據` : '個人血壓數據摘要';
  ctx.fillText(titleText, PAD, 118);

  ctx.fillStyle = '#E2E8F0';
  ctx.font = `600 22px ${FONT}`;
  const metaRight = `時段：${rangeLabel}   |   報告日期：${formatDateHK(toLocalDateKey())}`;
  ctx.fillText(metaRight, PAD, 152);

  y = 210;

  // Summary KPI Boxes (3 columns)
  const boxGap = 24;
  const boxW = (W - PAD * 2 - boxGap * 2) / 3;
  const boxH = 128;
  const kpis = [
    {
      label: '平均上壓 / 下壓',
      value: sortedBP.length ? `${avgSys} / ${avgDia}` : '--',
      sub: 'mmHg',
      accent: '#0F172A',
    },
    {
      label: '平均脈搏',
      value: sortedBP.length ? `${avgPulse}` : '--',
      sub: '次 / 分鐘',
      accent: '#0F172A',
    },
    {
      label: '上壓範圍 / 過高次數',
      value: sortedBP.length ? `${minSys} – ${maxSys}` : '--',
      sub: `過高警示：${highCount} 次`,
      accent: highCount > 0 ? '#B91C1C' : '#047857',
    },
  ];

  kpis.forEach((k, idx) => {
    const bx = PAD + idx * (boxW + boxGap);
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, y, boxW, boxH, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = `700 21px ${FONT}`;
    ctx.fillText(k.label, bx + 20, y + 36);

    ctx.fillStyle = '#0F172A';
    ctx.font = `800 38px ${FONT}`;
    ctx.fillText(k.value, bx + 20, y + 86);

    ctx.fillStyle = k.accent;
    ctx.font = `700 20px ${FONT}`;
    ctx.fillText(k.sub, bx + 20, y + 114);
  });

  y += boxH + 40;

  // Current Routine Medications Summary (for Doctor Reference)
  if (activeMeds.length > 0) {
    ensureSpace(80);
    ctx.fillStyle = '#0F172A';
    ctx.font = `800 28px ${FONT}`;
    ctx.fillText(`現正服用藥物（${activeMeds.length} 種）`, PAD, y);
    y += 18;

    ctx.strokeStyle = '#0F766E';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(PAD, y);
    ctx.lineTo(W - PAD, y);
    ctx.stroke();
    y += 28;

    for (const m of activeMeds) {
      ensureSpace(64);
      const medTitle =
        m.officialName && m.officialName !== m.name
          ? `${m.name}（${m.officialName}）`
          : m.name;
      ctx.fillStyle = '#0F172A';
      ctx.font = `700 23px ${FONT}`;
      ctx.fillText(`• ${medTitle}`, PAD, y);
      y += 28;

      ctx.fillStyle = '#475569';
      ctx.font = `500 20px ${FONT}`;
      ctx.fillText(
        `  劑量：${m.dosage} · 每日 ${m.timesPerDay} 次（${m.doseTimes.join('、')}）${
          m.notes ? ` · ${m.notes}` : ''
        }`,
        PAD,
        y
      );
      y += 32;
    }
    y += 18;
  }

  // Blood Pressure Table
  ensureSpace(120);
  ctx.fillStyle = '#0F172A';
  ctx.font = `800 28px ${FONT}`;
  ctx.fillText(`血壓與脈搏明細（共 ${sortedBP.length} 筆）`, PAD, y);
  y += 18;

  ctx.strokeStyle = '#0F766E';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();
  y += 16;

  const drawTableHeader = () => {
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(PAD, y, W - PAD * 2, 48);
    ctx.fillStyle = '#334155';
    ctx.font = `800 21px ${FONT}`;
    ctx.fillText('日期時間', PAD + 14, y + 32);
    ctx.fillText('上壓 / 下壓', PAD + 270, y + 32);
    ctx.fillText('脈搏', PAD + 490, y + 32);
    ctx.fillText('狀態', PAD + 610, y + 32);
    ctx.fillText('備註', PAD + 770, y + 32);
    y += 48;
  };

  drawTableHeader();

  if (sortedBP.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = `500 22px ${FONT}`;
    ctx.fillText('此時段暫無血壓紀錄。', PAD + 14, y + 42);
    y += 60;
  } else {
    for (let idx = 0; idx < sortedBP.length; idx++) {
      if (y + 52 > H - 90) {
        finalizePage();
        const next = createCanvas();
        canvas = next.canvas;
        ctx = next.ctx;
        y = PAD;
        drawTableHeader();
      }

      const r = sortedBP[idx];
      const st = classifyBP(r.systolic, r.diastolic);
      const rowBg = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
      ctx.fillStyle = rowBg;
      ctx.fillRect(PAD, y, W - PAD * 2, 48);

      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD, y + 48);
      ctx.lineTo(W - PAD, y + 48);
      ctx.stroke();

      ctx.fillStyle = '#0F172A';
      ctx.font = `600 21px ${FONT}`;
      ctx.fillText(formatDateTimeHK(r.measuredAt), PAD + 14, y + 31);

      ctx.font = `800 23px ${FONT}`;
      ctx.fillText(`${r.systolic} / ${r.diastolic}`, PAD + 270, y + 31);

      ctx.font = `600 21px ${FONT}`;
      ctx.fillText(`${r.pulse}`, PAD + 490, y + 31);

      ctx.fillStyle = st.dotColor;
      ctx.font = `800 21px ${FONT}`;
      ctx.fillText(st.label, PAD + 610, y + 31);

      ctx.fillStyle = '#475569';
      ctx.font = `500 20px ${FONT}`;
      const noteText = [r.arm === 'left' ? '左手' : r.arm === 'right' ? '右手' : '', r.note || '']
        .filter(Boolean)
        .join(' · ')
        .slice(0, 18);
      ctx.fillText(noteText || '—', PAD + 770, y + 31);

      y += 48;
    }
  }

  finalizePage();

  const pdfBytes = buildPdfFromJpegPages(pages);
  const blob = new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const fileName = `安心健康簿_血壓數據_${toLocalDateKey()}.pdf`;
  const pdfFile = new File([blob], fileName, { type: 'application/pdf' });

  // Try native Web Share API with PDF file (opens WhatsApp / Signal / AirDrop on mobile!)
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [pdfFile] })
  ) {
    try {
      await navigator.share({
        title: '安心健康簿 — 血壓數據報告',
        text: `附上 ${rangeLabel} 嘅血壓數據 PDF 報告。`,
        files: [pdfFile],
      });
      return 'shared';
    } catch (err) {
      // If user simply cancelled share sheet, don't force download
      if (err instanceof Error && err.name === 'AbortError') {
        return 'shared';
      }
    }
  }

  // Desktop / fallback: trigger direct PDF download
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return 'downloaded';
}
