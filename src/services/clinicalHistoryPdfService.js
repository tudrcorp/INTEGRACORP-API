// Generación optimizada de PDF de historia clínica (PDFKit, streaming).
// Solo ítems activos; sin secciones vacías; sin páginas en blanco.
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { notFound } = require('../utils/errors');
const clinicalHistoryService = require('./clinicalHistoryService');

const COLORS = {
  navy: '#031E36',
  blue: '#04335A',
  accent: '#4474A3',
  muted: '#6B8EB5',
  line: '#C4D4E6',
  softAlt: '#F4F7FB',
  white: '#FFFFFF',
  ink: '#1A2B3C',
  yes: '#2F6F4F',
  yesSoft: '#E4F0EA',
};

const MARGIN = { top: 40, bottom: 36, left: 36, right: 36 };
const HEADER_H = 58;
const FOOTER_H = 30;

const PATHOLOGICAL_FLAGS = {
  tension_alta: 'Hipertensión arterial',
  presion_arterial_alta: 'Presión arterial alta (registro)',
  asma: 'Asma',
  cardiacos: 'Antecedentes cardíacos',
  gastritis_ulceras: 'Gastritis / úlceras',
  enfermedad_autoimmune: 'Enfermedad autoinmune',
  trombosis_embooleanas: 'Trombosis / embolias',
  trombosis_venosa: 'Trombosis venosa',
  embooleania_pulmonar: 'Embolia pulmonar',
  fracturas: 'Fracturas',
  cancer: 'Cáncer',
  tranfusiones_sanguineas: 'Transfusiones sanguíneas (registro A)',
  transfusiones_sanguineas: 'Transfusiones sanguíneas (registro B)',
  tiroides: 'Tiroides',
  hepatitis: 'Hepatitis',
  moretones_frecuentes: 'Moretones frecuentes',
  psiquiatricas: 'Antecedentes psiquiátricos',
  covid: 'COVID-19',
  diabetes: 'Diabetes',
  diabetes_mellitus: 'Diabetes mellitus',
  alteraciones_coagulacion: 'Alteraciones de coagulación',
  coagulacion_anormal: 'Coagulación anormal',
  vih: 'VIH',
  neurologia: 'Neurología',
  ansiedad_angustia: 'Ansiedad / angustia',
  lupus: 'Lupus',
  tiene_cateter_venoso: 'Catéter venoso',
  varices_piernas: 'Varices en piernas',
  insuficiencia_arterial: 'Insuficiencia arterial',
  sangrado_cirugias_previas: 'Sangrado en cirugías previas',
  sangrado_cepillado_dental: 'Sangrado al cepillado',
};

const APP_FLAGS = {
  tension_alta_app: 'Hipertensión',
  diabetes_app: 'Diabetes',
  asma_app: 'Asma',
  cardiacos_app: 'Cardíacos',
  gastritis_ulceras_app: 'Gastritis / úlceras',
  enfermedad_autoimmune_app: 'Autoinmune',
  vih_app: 'VIH',
  trombosis_embooleanas_app: 'Trombosis / embolias',
  fracturas_app: 'Fracturas',
  cancer_app: 'Cáncer',
  tranfusiones_sanguineas_app: 'Transfusiones',
  tiroides_app: 'Tiroides',
  hepatitis_app: 'Hepatitis',
  moretones_frecuentes_app: 'Moretones frecuentes',
  transfusiones_sanguineas_app: 'Transfusiones (alt.)',
  psiquiatricas_app: 'Psiquiátricos',
  covid_app: 'COVID-19',
};

const HABIT_FLAGS = {
  tabaco: 'Tabaco',
  alcohol: 'Alcohol',
  drogas: 'Drogas',
  vacunas_recientes: 'Vacunas recientes',
};

const LOGO_CANDIDATES = [
  path.join(__dirname, '../../public/images/logoNewTDG.png'),
  path.join(__dirname, '../../public/images/logoWhiteTDG.png'),
];

function truthy(value) {
  return value === true || value === 1 || value === '1';
}

function cleanText(value) {
  if (value === null || value === undefined) {
    return '';
  }
  if (Array.isArray(value)) {
    return value.map((item) => cleanText(item)).filter(Boolean).join(', ');
  }
  if (typeof value === 'object') {
    try {
      const asJson = JSON.stringify(value);
      if (asJson === '{}' || asJson === '[]' || asJson === 'null') {
        return '';
      }
    } catch {
      return '';
    }
  }

  const text = String(value).replace(/\s+/g, ' ').trim();
  if (!text || text === '[]' || text === '{}' || text === 'null' || text === 'undefined' || text === '—') {
    return '';
  }
  return text;
}

function hasText(value) {
  return cleanText(value) !== '';
}

function textOrDash(value) {
  const text = cleanText(value);
  return text === '' ? '—' : text;
}

function formatDate(value) {
  if (!value) {
    return '—';
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return textOrDash(value);
  }
  return date.toLocaleDateString('es-VE', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

function resolveLogoPath() {
  return LOGO_CANDIDATES.find((candidate) => fs.existsSync(candidate)) || null;
}

function activeFlags(history, map) {
  return Object.entries(map)
    .filter(([key]) => truthy(history[key]))
    .map(([, label]) => label);
}

function contentWidth(doc) {
  return doc.page.width - MARGIN.left - MARGIN.right;
}

function contentTop() {
  return HEADER_H + 10;
}

function contentBottom(doc) {
  return doc.page.height - MARGIN.bottom - FOOTER_H;
}

function measure(doc, text, options = {}) {
  return doc.heightOfString(String(text ?? ''), {
    width: options.width || contentWidth(doc),
    lineGap: options.lineGap || 0,
  });
}

function ensureSpace(doc, needed) {
  if (doc.y + needed <= contentBottom(doc)) {
    return;
  }
  doc.addPage();
  doc.y = contentTop();
}

/**
 * Dibuja header/footer desactivando márgenes temporales.
 * Evita que PDFKit cree páginas nuevas al escribir fuera del área de contenido.
 */
function withOpenMargins(doc, drawFn) {
  const margins = doc.page.margins;
  const prev = {
    top: margins.top,
    bottom: margins.bottom,
    left: margins.left,
    right: margins.right,
  };

  margins.top = 0;
  margins.bottom = 0;
  margins.left = 0;
  margins.right = 0;

  try {
    drawFn();
  } finally {
    margins.top = prev.top;
    margins.bottom = prev.bottom;
    margins.left = prev.left;
    margins.right = prev.right;
  }
}

function drawPageChrome(doc, logoPath, pageIndex, pageCount, generatedLabel) {
  withOpenMargins(doc, () => {
    doc.save();
    doc.rect(0, 0, doc.page.width, HEADER_H).fill(COLORS.navy);

    if (logoPath) {
      try {
        doc.image(logoPath, MARGIN.left, 12, { height: 28, fit: [140, 28] });
      } catch {
        // continuar sin logo
      }
    }

    const titleX = logoPath ? MARGIN.left + 150 : MARGIN.left;
    const titleW = doc.page.width - titleX - MARGIN.right;

    doc
      .fillColor(COLORS.white)
      .font('Helvetica-Bold')
      .fontSize(12)
      .text('Historia clínica', titleX, 14, {
        width: titleW,
        lineBreak: false,
        ellipsis: true,
      });

    doc
      .fillColor('#C4D4E6')
      .font('Helvetica')
      .fontSize(8)
      .text('Portal del paciente · Documento confidencial', titleX, 32, {
        width: titleW,
        lineBreak: false,
        ellipsis: true,
      });
    doc.restore();

    const footerY = doc.page.height - 24;
    doc
      .strokeColor(COLORS.line)
      .lineWidth(0.6)
      .moveTo(MARGIN.left, footerY - 8)
      .lineTo(doc.page.width - MARGIN.right, footerY - 8)
      .stroke();

    const leftFooter = generatedLabel
      ? `Uso clínico confidencial · ${generatedLabel}`
      : 'Uso clínico confidencial';

    doc
      .fillColor(COLORS.muted)
      .font('Helvetica')
      .fontSize(7)
      .text(leftFooter, MARGIN.left, footerY - 2, {
        width: contentWidth(doc) - 56,
        lineBreak: false,
        ellipsis: true,
      });

    doc.text(`${pageIndex}/${pageCount}`, MARGIN.left, footerY - 2, {
      width: contentWidth(doc),
      align: 'right',
      lineBreak: false,
    });
  });
}

function sectionTitle(doc, title) {
  const h = 20;
  ensureSpace(doc, h + 6);
  const y = doc.y;
  const w = contentWidth(doc);

  doc.roundedRect(MARGIN.left, y, w, h, 4).fill(COLORS.blue);
  doc
    .fillColor(COLORS.white)
    .font('Helvetica-Bold')
    .fontSize(9.5)
    .text(title, MARGIN.left + 10, y + 5, {
      width: w - 20,
      lineBreak: false,
      ellipsis: true,
    });

  doc.y = y + h + 6;
}

function infoCard(doc, rows) {
  const gap = 6;
  const colW = (contentWidth(doc) - gap) / 2;
  const padX = 8;
  const padY = 5;

  const cells = rows.map(([label, value]) => {
    const valueText = textOrDash(value);
    doc.font('Helvetica-Bold').fontSize(8.5);
    const valueH = Math.max(10, measure(doc, valueText, { width: colW - padX * 2 }));
    return {
      label: cleanText(label) || label,
      value: valueText,
      height: padY + 10 + 2 + valueH + padY,
    };
  });

  for (let i = 0; i < cells.length; i += 2) {
    const left = cells[i];
    const right = cells[i + 1];
    const rowH = Math.max(left.height, right ? right.height : 0, 28);
    ensureSpace(doc, rowH + 4);

    const y = doc.y;
    drawInfoCell(doc, left, MARGIN.left, y, colW, rowH, padX, padY);
    if (right) {
      drawInfoCell(doc, right, MARGIN.left + colW + gap, y, colW, rowH, padX, padY);
    }
    doc.y = y + rowH + 4;
  }
}

function drawInfoCell(doc, cell, x, y, w, h, padX, padY) {
  doc.roundedRect(x, y, w, h, 4).fill(COLORS.softAlt);
  doc.roundedRect(x, y, w, h, 4).strokeColor(COLORS.line).lineWidth(0.5).stroke();

  doc
    .fillColor(COLORS.muted)
    .font('Helvetica')
    .fontSize(7)
    .text(cell.label, x + padX, y + padY, {
      width: w - padX * 2,
      ellipsis: true,
      lineBreak: false,
    });

  // Altura controlada: no dejar que PDFKit paginee solo.
  doc
    .fillColor(COLORS.ink)
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .text(cell.value, x + padX, y + padY + 11, {
      width: w - padX * 2,
      height: h - padY - 13,
      ellipsis: true,
    });
}

function noteCard(doc, label, value) {
  if (!hasText(value)) {
    return false;
  }

  const text = cleanText(value);
  const pad = 7;
  const labelH = 10;

  doc.font('Helvetica').fontSize(8.5);
  const bodyH = measure(doc, text, { width: contentWidth(doc) - pad * 2 - 4, lineGap: 1 });
  const h = pad + labelH + 3 + bodyH + pad;

  ensureSpace(doc, h + 5);
  const y = doc.y;
  const w = contentWidth(doc);

  doc.roundedRect(MARGIN.left, y, w, h, 4).fill(COLORS.white);
  doc.roundedRect(MARGIN.left, y, w, h, 4).strokeColor(COLORS.line).lineWidth(0.6).stroke();
  doc.rect(MARGIN.left, y, 3, h).fill(COLORS.accent);

  doc
    .fillColor(COLORS.blue)
    .font('Helvetica-Bold')
    .fontSize(8)
    .text(cleanText(label), MARGIN.left + pad + 3, y + pad, {
      width: w - pad * 2 - 3,
      ellipsis: true,
      lineBreak: false,
    });

  doc
    .fillColor(COLORS.ink)
    .font('Helvetica')
    .fontSize(8.5)
    .text(text, MARGIN.left + pad + 3, y + pad + labelH + 3, {
      width: w - pad * 2 - 3,
      height: bodyH + 2,
      lineGap: 1,
    });

  doc.y = y + h + 5;
  return true;
}

function notesBlock(doc, title, notes) {
  const filled = notes.filter(([, value]) => hasText(value));
  if (filled.length === 0) {
    return;
  }

  sectionTitle(doc, title);
  for (const [label, value] of filled) {
    noteCard(doc, label, value);
  }
}

function flagsSection(doc, title, activeLabels) {
  if (!activeLabels.length) {
    return;
  }

  sectionTitle(doc, title);

  ensureSpace(doc, 12);
  doc
    .fillColor(COLORS.ink)
    .font('Helvetica')
    .fontSize(8)
    .text(`${activeLabels.length} ítem(s) activo(s)`, MARGIN.left, doc.y, {
      width: contentWidth(doc),
      lineBreak: false,
    });
  doc.y += 10;

  const cols = 3;
  const gap = 5;
  const colW = (contentWidth(doc) - gap * (cols - 1)) / cols;
  const padX = 5;
  const padY = 4;

  for (let i = 0; i < activeLabels.length; i += cols) {
    const rowItems = activeLabels.slice(i, i + cols);
    doc.font('Helvetica').fontSize(8);
    const heights = rowItems.map((label) =>
      Math.max(10, measure(doc, label, { width: colW - padX * 2 - 16 }))
    );
    const rowH = Math.max(...heights) + padY * 2;

    ensureSpace(doc, rowH + 3);
    const y = doc.y;

    rowItems.forEach((label, idx) => {
      const x = MARGIN.left + idx * (colW + gap);
      doc.roundedRect(x, y, colW, rowH, 3).fill(COLORS.yesSoft);
      doc
        .fillColor(COLORS.yes)
        .font('Helvetica-Bold')
        .fontSize(7)
        .text('SÍ', x + padX, y + padY, { width: 14, lineBreak: false });
      doc
        .fillColor(COLORS.ink)
        .font('Helvetica')
        .fontSize(8)
        .text(label, x + padX + 16, y + padY, {
          width: colW - padX * 2 - 16,
          height: rowH - padY * 2,
          ellipsis: true,
        });
    });

    doc.y = y + rowH + 3;
  }

  doc.y += 2;
}

function applyChromeToAllPages(doc, logoPath, generatedLabel) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(range.start + i);
    drawPageChrome(doc, logoPath, i + 1, range.count, generatedLabel);
  }
}

async function streamClinicalHistoryPdf(patient, res) {
  const history = await clinicalHistoryService.getLatestHistory(patient.id);
  if (!history) {
    throw notFound('No hay historia clínica registrada para este paciente');
  }

  const logoPath = resolveLogoPath();
  const safeId = String(patient.nro_identificacion || patient.id)
    .replace(/[^\w.-]+/g, '_')
    .slice(0, 60);
  const filename = `historia-clinica-${safeId}.pdf`;
  const generatedLabel = `Generado ${formatDate(new Date())}`;

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');

  const doc = new PDFDocument({
    size: 'LETTER',
    autoFirstPage: true,
    bufferPages: true,
    margins: {
      top: contentTop(),
      bottom: MARGIN.bottom + FOOTER_H,
      left: MARGIN.left,
      right: MARGIN.right,
    },
    info: {
      Title: `Historia clínica — ${cleanText(patient.full_name) || safeId}`,
      Author: 'Portal del Paciente',
      Subject: 'Historia clínica detallada',
      Creator: 'portal-paciente-api',
    },
  });

  doc.pipe(res);
  doc.y = contentTop();

  let sectionNo = 1;

  sectionTitle(doc, `${sectionNo}. Datos del paciente`);
  sectionNo += 1;
  infoCard(doc, [
    ['Nombre completo', patient.full_name],
    ['Identificación', patient.nro_identificacion],
    ['Fecha de nacimiento', formatDate(patient.birth_date)],
    ['Edad', patient.age],
    ['Sexo', patient.sex],
    ['Teléfono', patient.phone || patient.phone_contact],
    ['Correo', patient.email],
    ['Dirección', patient.address],
  ]);

  sectionTitle(doc, `${sectionNo}. Identificación del registro`);
  sectionNo += 1;
  infoCard(doc, [
    ['Código de historia', history.code],
    ['Fecha de historia', formatDate(history.history_date)],
    ['Última actualización', formatDate(history.updated_at)],
    ['Fecha de creación', formatDate(history.created_at)],
  ]);

  const generalNotes = [
    ['Observaciones personales', history.observations_personal],
    ['Observaciones de diagnóstico', history.observations_diagnosis],
  ];
  if (generalNotes.some(([, value]) => hasText(value))) {
    notesBlock(doc, `${sectionNo}. Información general — observaciones`, generalNotes);
    sectionNo += 1;
  }

  const familyNotes = [
    ['Antecedentes familiares', history.section_family_observations],
  ];
  if (familyNotes.some(([, value]) => hasText(value))) {
    notesBlock(doc, `${sectionNo}. Antecedentes familiares`, familyNotes);
    sectionNo += 1;
  }

  const pathological = activeFlags(history, PATHOLOGICAL_FLAGS);
  if (pathological.length) {
    flagsSection(doc, `${sectionNo}. Antecedentes patológicos`, pathological);
    sectionNo += 1;
  }
  noteCard(doc, 'Observaciones patológicas', history.observations_pathological);
  noteCard(doc, 'Observaciones adicionales (patológicos)', history.section_pathological_observations);

  const appDeclared = activeFlags(history, APP_FLAGS);
  if (appDeclared.length) {
    flagsSection(doc, `${sectionNo}. Patológicos declarados por app`, appDeclared);
    sectionNo += 1;
  }

  const habits = activeFlags(history, HABIT_FLAGS);
  if (habits.length) {
    flagsSection(doc, `${sectionNo}. Hábitos y social`, habits);
    sectionNo += 1;
  }
  noteCard(doc, 'Observaciones no patológicas', history.observations_not_pathological);
  noteCard(doc, 'Observaciones adicionales (hábitos)', history.section_no_pathological_observations);

  const surgicalNotes = [
    ['Cirugías', history.history_surgical],
    ['Observaciones adicionales', history.section_surgical_observations],
  ];
  if (surgicalNotes.some(([, value]) => hasText(value))) {
    notesBlock(doc, `${sectionNo}. Quirúrgicos`, surgicalNotes);
    sectionNo += 1;
  }

  const allergyNotes = [
    ['Alergias', history.allergies],
    ['Observaciones de alergias', history.observations_allergies],
  ];
  if (allergyNotes.some(([, value]) => hasText(value))) {
    notesBlock(doc, `${sectionNo}. Alergias`, allergyNotes);
    sectionNo += 1;
  }

  const medicationNotes = [
    ['Medicamentos / suplementos', history.medications_supplements],
    ['Observaciones de medicación', history.observations_medication],
  ];
  if (medicationNotes.some(([, value]) => hasText(value))) {
    notesBlock(doc, `${sectionNo}. Medicamentos`, medicationNotes);
    sectionNo += 1;
  }

  const gynRows = [
    ['Edad 1.ª menstruación', history.edad_primera_menstruation],
    ['FUR', formatDate(history.fecha_ultima_regla)],
    ['Embarazos', history.numero_embarazos],
    ['Partos', history.numero_partos],
    ['Abortos', history.numero_abortos],
    ['Cesáreas', history.cesareas],
  ];
  const hasGyn =
    gynRows.some(([, value]) => hasText(value) && textOrDash(value) !== '—')
    || hasText(history.observations_ginecologica)
    || hasText(history.section_gynecological_observations);

  if (hasGyn) {
    sectionTitle(doc, `${sectionNo}. Antecedentes ginecológicos`);
    sectionNo += 1;
    infoCard(doc, gynRows);
    noteCard(doc, 'Observaciones ginecológicas', history.observations_ginecologica);
    noteCard(doc, 'Observaciones adicionales', history.section_gynecological_observations);
  }

  // Chrome al final, con márgenes abiertos para no crear páginas fantasma.
  applyChromeToAllPages(doc, logoPath, generatedLabel);
  doc.end();

  return new Promise((resolve, reject) => {
    doc.on('end', resolve);
    doc.on('error', reject);
    res.on('error', reject);
  });
}

module.exports = {
  streamClinicalHistoryPdf,
};
