// Catálogo de documentos clínicos del paciente.
// Optimizado: consultas en paralelo + mapas en memoria (doctores/servicios cacheados).
const fs = require('fs');
const path = require('path');
const { query, resolveStoragePath } = require('../config/database');
const cache = require('../cache/memoryCache');
const env = require('../config/env');
const { parseJsonArray } = require('../utils/jsonFields');
const { badRequest, notFound } = require('../utils/errors');
const qualitySurveyService = require('./qualitySurveyService');

function integracorpStorageBaseUrl() {
  if (env.integracorp.storageBaseUrl) {
    return env.integracorp.storageBaseUrl;
  }
  if (env.integracorp.url) {
    return `${env.integracorp.url}/storage`;
  }
  return '';
}

function clinicalPublicUrl(relativePath) {
  const relative = String(relativePath || '').replace(/^\/+/, '');
  const base = integracorpStorageBaseUrl();
  if (!relative || !base) {
    return null;
  }
  return `${base}/${relative}`;
}

function isRemoteClinicalPath(relativePath) {
  const relative = String(relativePath || '').replace(/^\/+/, '');
  return relative !== '' && !relative.startsWith('portal-patient-documents/');
}

const STATUS_LABELS = {
  open: 'Abierto',
  closed: 'Cerrado',
  pending: 'Pendiente',
  in_progress: 'En progreso',
  completed: 'Completado',
};

function formatStatus(status) {
  const key = String(status || '').toLowerCase();
  return STATUS_LABELS[key] || (status ? String(status) : 'Sin estatus');
}

function caseCode(caseRow) {
  return caseRow.code ? String(caseRow.code) : `CASO-${caseRow.id}`;
}

function fileExists(relativePath) {
  if (!relativePath) {
    return false;
  }
  try {
    const absolute = resolveStoragePath(relativePath);
    if (fs.existsSync(absolute)) {
      return true;
    }
  } catch {
    // Continúa con fallback remoto.
  }

  // Producción sin NFS: los clínicos se sirven desde Integracorp.
  return isRemoteClinicalPath(relativePath) && Boolean(integracorpStorageBaseUrl());
}

function resolveLocalOrRemote(relativePath, downloadName) {
  const relative = String(relativePath || '').replace(/^\/+/, '');
  const absolute = resolveStoragePath(relative);
  if (fs.existsSync(absolute)) {
    return { absolute, downloadName, remoteUrl: null };
  }

  const remoteUrl = clinicalPublicUrl(relative);
  if (remoteUrl && isRemoteClinicalPath(relative)) {
    return { absolute: null, downloadName, remoteUrl };
  }

  throw notFound('Archivo no disponible en storage');
}

/**
 * ID estable para entradas JSON (varios PDFs por consulta/coordinación).
 * Debe coincidir con el algoritmo PHP del catálogo Laravel.
 */
function documentSourceId(filePath, uploadedAt, fallbackId = 0) {
  const key = `${String(filePath || '').replace(/^\/+/, '')}|${uploadedAt || ''}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const id = hash >>> 0;
  return id || Number(fallbackId) || 1;
}

function makeEntry({
  source,
  sourceId,
  caseId,
  caseCodeValue,
  category,
  documentName,
  uploadReason = null,
  types = [],
  filePath,
  uploadedAt = null,
}) {
  const relative = String(filePath || '').replace(/^\/+/, '');
  return {
    source,
    source_id: sourceId,
    case_id: caseId,
    case_code: caseCodeValue,
    category,
    document_name: documentName,
    upload_reason: uploadReason,
    types,
    file_path: relative,
    uploaded_at: uploadedAt,
    exists: fileExists(relative),
  };
}

function normalizeUploadedDocuments(raw) {
  const list = parseJsonArray(raw);
  return list.filter((item) => item && typeof item === 'object');
}

function entryFromUploaded(uploaded, meta) {
  const filePath = String(uploaded.file_path || '').trim();
  if (!filePath) {
    return null;
  }

  const documentName = String(uploaded.document_name || '').trim() || path.basename(filePath);
  const types = Array.isArray(uploaded.document_types)
    ? uploaded.document_types.map((t) => String(t).trim()).filter(Boolean)
    : [];

  const uploadedAt = uploaded.uploaded_at || meta.fallbackUploadedAt || null;

  return makeEntry({
    ...meta,
    // Cada PDF del JSON necesita un source_id único para la descarga.
    sourceId: documentSourceId(filePath, uploadedAt, meta.sourceId),
    documentName,
    types: types.length ? types : [meta.reference || 'Documento'],
    filePath,
    uploadedAt,
  });
}

/**
 * Mapas id→nombre cacheados (cambian poco, se comparten entre pacientes).
 */
async function getCatalogMaps() {
  return cache.wrap('catalog:doctors-services', env.cache.catalogsTtlSeconds, async () => {
    const [doctors, services] = await Promise.all([
      query('SELECT id, full_name FROM telemedicine_doctors'),
      query('SELECT id, name FROM telemedicine_service_lists'),
    ]);

    return {
      doctors: Object.fromEntries(doctors.map((d) => [d.id, d.full_name])),
      services: Object.fromEntries(services.map((s) => [s.id, s.name])),
    };
  });
}

// Cacheamos existencia de tablas/columnas: information_schema es caro bajo carga.
const schemaCache = new Map();

async function tableExists(tableName) {
  const key = `table:${tableName}`;
  if (schemaCache.has(key)) {
    return schemaCache.get(key);
  }

  try {
    const rows = await query(
      `SELECT 1 AS ok
       FROM information_schema.tables
       WHERE table_schema = DATABASE()
         AND table_name = :tableName
       LIMIT 1`,
      { tableName }
    );
    const exists = rows.length > 0;
    schemaCache.set(key, exists);
    return exists;
  } catch {
    schemaCache.set(key, false);
    return false;
  }
}

async function columnExists(tableName, columnName) {
  const key = `col:${tableName}.${columnName}`;
  if (schemaCache.has(key)) {
    return schemaCache.get(key);
  }

  try {
    const rows = await query(
      `SELECT 1 AS ok
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = :tableName
         AND column_name = :columnName
       LIMIT 1`,
      { tableName, columnName }
    );
    const exists = rows.length > 0;
    schemaCache.set(key, exists);
    return exists;
  } catch {
    schemaCache.set(key, false);
    return false;
  }
}

/**
 * Documentos asociados a un caso (todas las fuentes relevantes).
 */
async function documentsForCase(caseRow, patientId) {
  if (Number(caseRow.telemedicine_patient_id) !== Number(patientId)) {
    return [];
  }

  const code = caseCode(caseRow);
  const entries = [];

  // 1) Referencias médicas de telemedicina
  const telemedicineDocs = await query(
    `SELECT id, name, created_at
     FROM telemedicine_documents
     WHERE telemedicine_case_id = :caseId
       AND telemedicine_patient_id = :patientId
     ORDER BY created_at DESC`,
    { caseId: caseRow.id, patientId }
  );

  for (const doc of telemedicineDocs) {
    const fileName = String(doc.name || '').replace(/^\/+/, '');
    entries.push(
      makeEntry({
        source: 'telemedicine_document',
        sourceId: doc.id,
        caseId: caseRow.id,
        caseCodeValue: code,
        category: 'Referencia médica',
        documentName: path.basename(fileName),
        types: ['Consignación del caso'],
        filePath: `telemedicina-doc/${fileName}`,
        uploadedAt: doc.created_at,
      })
    );
  }

  // 2) Uploads en consultas
  const hasConsultationUploads = await columnExists(
    'telemedicine_consultation_patients',
    'uploaded_documents'
  );

  if (hasConsultationUploads) {
    const consultations = await query(
      `SELECT id, code_reference, uploaded_documents, created_at, updated_at
       FROM telemedicine_consultation_patients
       WHERE telemedicine_case_id = :caseId
       ORDER BY created_at DESC`,
      { caseId: caseRow.id }
    );

    for (const consultation of consultations) {
      const reference = consultation.code_reference || `CONS-${consultation.id}`;
      for (const uploaded of normalizeUploadedDocuments(consultation.uploaded_documents)) {
        const entry = entryFromUploaded(uploaded, {
          source: 'consultation_upload',
          sourceId: consultation.id,
          caseId: caseRow.id,
          caseCodeValue: code,
          category: 'Consulta telemedicina',
          reference,
          fallbackUploadedAt: consultation.updated_at || consultation.created_at,
        });
        if (entry) {
          entries.push(entry);
        }
      }
    }
  }

  // 3) Coordinaciones / clínica / órdenes (si existen las tablas)
  if (await tableExists('operation_coordination_services')) {
    const coordinations = await query(
      `SELECT *
       FROM operation_coordination_services
       WHERE telemedicine_case_id = :caseId
       ORDER BY created_at DESC`,
      { caseId: caseRow.id }
    );

    const coordinationIds = coordinations.map((c) => c.id);
    const hasCoordUploads = await columnExists(
      'operation_coordination_services',
      'uploaded_documents'
    );

    for (const coordination of coordinations) {
      const reference =
        coordination.reference_number ||
        `COO-${String(coordination.id).padStart(6, '0')}`;

      if (hasCoordUploads) {
        for (const uploaded of normalizeUploadedDocuments(coordination.uploaded_documents)) {
          const entry = entryFromUploaded(uploaded, {
            source: 'coordination_upload',
            sourceId: coordination.id,
            caseId: caseRow.id,
            caseCodeValue: code,
            category: 'Coordinación clínica',
            reference,
            fallbackUploadedAt: coordination.updated_at || coordination.created_at,
          });
          if (entry) {
            entries.push(entry);
          }
        }
      }
    }

    if (coordinationIds.length && (await tableExists('operation_coordination_clinic_documents'))) {
      // IN dinámico seguro: construimos placeholders numerados.
      const placeholders = coordinationIds.map((_, i) => `:cid${i}`).join(', ');
      const params = Object.fromEntries(
        coordinationIds.map((id, i) => [`cid${i}`, id])
      );

      const clinicDocs = await query(
        `SELECT *
         FROM operation_coordination_clinic_documents
         WHERE operation_coordination_service_id IN (${placeholders})
         ORDER BY created_at DESC`,
        params
      );

      for (const clinic of clinicDocs) {
        const filePath = String(clinic.path || '').replace(/^\/+/, '');
        if (!filePath) {
          continue;
        }

        const categoryMap = {
          ingreso: 'Clínica · Ingreso',
          egreso: 'Clínica · Egreso',
        };

        entries.push(
          makeEntry({
            source: 'clinic_document',
            sourceId: clinic.id,
            caseId: caseRow.id,
            caseCodeValue: code,
            category: categoryMap[clinic.category] || 'Documento clínico',
            documentName: clinic.original_filename || path.basename(filePath),
            types: [String(clinic.category || 'clínico')],
            filePath,
            uploadedAt: clinic.created_at,
          })
        );
      }
    }

    if (coordinationIds.length && (await tableExists('operation_service_orders'))) {
      const placeholders = coordinationIds.map((_, i) => `:oid${i}`).join(', ');
      const params = Object.fromEntries(
        coordinationIds.map((id, i) => [`oid${i}`, id])
      );

      const orders = await query(
        `SELECT *
         FROM operation_service_orders
         WHERE operation_coordination_service_id IN (${placeholders})
         ORDER BY created_at DESC`,
        params
      );

      const hasOrderUploads = await columnExists('operation_service_orders', 'uploaded_documents');

      for (const order of orders) {
        if (order.service_order_pdf_path) {
          entries.push(
            makeEntry({
              source: 'service_order',
              sourceId: order.id,
              caseId: caseRow.id,
              caseCodeValue: code,
              category: 'Orden de servicio',
              documentName: `orden-servicio-${order.id}.pdf`,
              types: [order.service_type, order.status].filter(Boolean).map(String),
              filePath: String(order.service_order_pdf_path),
              uploadedAt: order.updated_at || order.created_at,
            })
          );
        }

        if (hasOrderUploads) {
          const reference = order.order_number || `OS-${order.id}`;
          for (const uploaded of normalizeUploadedDocuments(order.uploaded_documents)) {
            const entry = entryFromUploaded(uploaded, {
              source: 'service_order_upload',
              sourceId: order.id,
              caseId: caseRow.id,
              caseCodeValue: code,
              category: 'Orden de servicio',
              reference,
              fallbackUploadedAt: order.updated_at || order.created_at,
            });
            if (entry) {
              entries.push(entry);
            }
          }
        }
      }
    }
  }

  // 4) Uploads del paciente ligados al caso
  if (await tableExists('telemedicine_patient_uploaded_documents')) {
    const uploads = await query(
      `SELECT id, document_name, upload_reason, stored_filename, created_at
       FROM telemedicine_patient_uploaded_documents
       WHERE telemedicine_case_id = :caseId
         AND telemedicine_patient_id = :patientId
       ORDER BY created_at DESC`,
      { caseId: caseRow.id, patientId }
    );

    for (const upload of uploads) {
      entries.push(
        makeEntry({
          source: 'patient_upload',
          sourceId: upload.id,
          caseId: caseRow.id,
          caseCodeValue: code,
          category: 'Mis documentos',
          documentName: upload.document_name,
          uploadReason: upload.upload_reason,
          types: ['Cargado por ti'],
          filePath: `portal-patient-documents/${patientId}/${upload.stored_filename}`,
          uploadedAt: upload.created_at,
        })
      );
    }
  }

  return entries;
}

async function generalPatientDocuments(patientId) {
  if (!(await tableExists('telemedicine_patient_uploaded_documents'))) {
    return [];
  }

  const uploads = await query(
    `SELECT id, document_name, upload_reason, stored_filename, created_at
     FROM telemedicine_patient_uploaded_documents
     WHERE telemedicine_patient_id = :patientId
       AND telemedicine_case_id IS NULL
     ORDER BY created_at DESC`,
    { patientId }
  );

  return uploads.map((upload) =>
    makeEntry({
      source: 'patient_upload',
      sourceId: upload.id,
      caseId: null,
      caseCodeValue: 'Sin caso asociado',
      category: 'Mis documentos',
      documentName: upload.document_name,
      uploadReason: upload.upload_reason,
      types: ['Documento externo', 'Cargado por ti'],
      filePath: `portal-patient-documents/${patientId}/${upload.stored_filename}`,
      uploadedAt: upload.created_at,
    })
  );
}

/**
 * Payload completo de la pantalla Documentos (casos + docs generales + summary).
 */
async function buildDocumentsPayload(patient) {
  const patientId = patient.id;
  const maps = await getCatalogMaps();

  const [cases, consultations, generalDocuments, completedSurveyCaseIds] = await Promise.all([
    query(
      `SELECT id, code, status, reason, telemedicine_doctor_id, telemedicine_patient_id,
              created_at, updated_at
       FROM telemedicine_cases
       WHERE telemedicine_patient_id = :patientId
       ORDER BY updated_at DESC, id DESC`,
      { patientId }
    ),
    query(
      `SELECT id, telemedicine_case_id, telemedicine_doctor_id, telemedicine_service_list_id,
              created_at, updated_at
       FROM telemedicine_consultation_patients
       WHERE telemedicine_patient_id = :patientId
       ORDER BY created_at DESC`,
      { patientId }
    ),
    generalPatientDocuments(patientId),
    qualitySurveyService.completedCaseIds(patientId).catch(() => new Set()),
  ]);

  const consultationsByCase = new Map();
  for (const consultation of consultations) {
    const key = consultation.telemedicine_case_id;
    if (!consultationsByCase.has(key)) {
      consultationsByCase.set(key, []);
    }
    consultationsByCase.get(key).push(consultation);
  }

  // Documentos por caso en paralelo (acelera pacientes con muchos casos).
  const caseDocumentsList = await Promise.all(
    cases.map((caseRow) => documentsForCase(caseRow, patientId))
  );

  const casesPayload = cases.map((caseRow, index) => {
    const caseConsultations = consultationsByCase.get(caseRow.id) || [];
    const documents = caseDocumentsList[index];

    const doctorIds = new Set(
      [caseRow.telemedicine_doctor_id, ...caseConsultations.map((c) => c.telemedicine_doctor_id)]
        .filter(Boolean)
        .map(Number)
    );
    const doctors = [...doctorIds]
      .map((id) => maps.doctors[id])
      .filter(Boolean);

    const services = [
      ...new Set(
        caseConsultations
          .map((c) => maps.services[c.telemedicine_service_list_id])
          .filter(Boolean)
      ),
    ];

    const referenceDate =
      caseConsultations[0]?.created_at || caseRow.updated_at || caseRow.created_at || null;

    return {
      id: caseRow.id,
      code: caseCode(caseRow),
      status: formatStatus(caseRow.status),
      reason: caseRow.reason,
      updated_at: caseRow.updated_at,
      reference_date: referenceDate,
      doctors,
      doctors_label: doctors.length ? doctors.join(', ') : 'Sin doctor registrado',
      services,
      services_label: services.length ? services.join(', ') : 'Sin servicio registrado',
      documents,
      document_count: documents.length,
      quality_survey_completed: completedSurveyCaseIds.has(Number(caseRow.id)),
    };
  });

  const patientUploadCount =
    casesPayload.reduce(
      (acc, c) => acc + c.documents.filter((d) => d.source === 'patient_upload').length,
      0
    ) + generalDocuments.filter((d) => d.source === 'patient_upload').length;

  return {
    cases: casesPayload,
    general_documents: generalDocuments,
    summary: {
      cases: casesPayload.length,
      documents:
        casesPayload.reduce((acc, c) => acc + c.document_count, 0) + generalDocuments.length,
      patient_uploads: patientUploadCount,
    },
    patient_cases: casesPayload.map((c) => ({
      id: c.id,
      code: c.code,
      label: [c.code, c.services_label !== 'Sin servicio registrado' ? c.services_label : null]
        .filter(Boolean)
        .join(' · '),
    })),
  };
}

/**
 * Lista ligera de casos (selector de upload).
 */
async function listCases(patientId) {
  const rows = await query(
    `SELECT id, code, status, updated_at
     FROM telemedicine_cases
     WHERE telemedicine_patient_id = :patientId
     ORDER BY updated_at DESC, id DESC`,
    { patientId }
  );

  return rows.map((row) => ({
    id: row.id,
    code: caseCode(row),
    status: formatStatus(row.status),
    updated_at: row.updated_at,
  }));
}

/**
 * Persiste un documento subido por el paciente.
 */
async function storeUploadedDocument(patient, payload, file) {
  const caseId = payload.telemedicine_case_id
    ? Number(payload.telemedicine_case_id)
    : null;

  if (caseId) {
    const owned = await query(
      `SELECT id FROM telemedicine_cases
       WHERE id = :caseId AND telemedicine_patient_id = :patientId
       LIMIT 1`,
      { caseId, patientId: patient.id }
    );
    if (!owned[0]) {
      throw forbidden('El caso no pertenece al paciente autenticado');
    }
  }

  const documentName = String(payload.document_name || '').trim();
  const uploadReason = String(payload.upload_reason || '').trim();

  if (documentName.length < 2) {
    throw badRequest('Indica un nombre de documento válido');
  }
  if (uploadReason.length < 2) {
    throw badRequest('Indica el motivo de la carga');
  }

  const result = await query(
    `INSERT INTO telemedicine_patient_uploaded_documents
      (telemedicine_patient_id, telemedicine_case_id, document_name, upload_reason,
       stored_filename, mime_type, file_size, created_at, updated_at)
     VALUES
      (:patientId, :caseId, :documentName, :uploadReason,
       :storedFilename, :mimeType, :fileSize, NOW(), NOW())`,
    {
      patientId: patient.id,
      caseId,
      documentName,
      uploadReason,
      storedFilename: file.filename,
      mimeType: file.mimetype || null,
      fileSize: file.size || null,
    }
  );

  return {
    id: result.insertId,
    telemedicine_case_id: caseId,
    document_name: documentName,
    upload_reason: uploadReason,
    stored_filename: file.filename,
    file_path: `portal-patient-documents/${patient.id}/${file.filename}`,
  };
}

/**
 * Resuelve path absoluto + nombre de descarga con ownership.
 */
async function resolveDownload(patient, source, id) {
  const sourceId = Number(id);
  if (!sourceId) {
    throw badRequest('ID de documento inválido');
  }

  if (source === 'patient_upload') {
    const rows = await query(
      `SELECT id, document_name, stored_filename, telemedicine_case_id
       FROM telemedicine_patient_uploaded_documents
       WHERE id = :id AND telemedicine_patient_id = :patientId
       LIMIT 1`,
      { id: sourceId, patientId: patient.id }
    );
    const doc = rows[0];
    if (!doc) {
      throw notFound('Documento no encontrado');
    }

    await qualitySurveyService.assertCompletedForCase(patient.id, doc.telemedicine_case_id);

    const relative = `portal-patient-documents/${patient.id}/${doc.stored_filename}`;
    const absolute = resolveStoragePath(relative);
    if (!fs.existsSync(absolute)) {
      throw notFound('Archivo no disponible en storage');
    }

    const ext = path.extname(doc.stored_filename);
    const base = String(doc.document_name || 'documento')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

    return { absolute, downloadName: `${base || 'documento'}${ext}`, remoteUrl: null };
  }

  if (source === 'telemedicine_document') {
    const rows = await query(
      `SELECT id, name, telemedicine_case_id
       FROM telemedicine_documents
       WHERE id = :id AND telemedicine_patient_id = :patientId
       LIMIT 1`,
      { id: sourceId, patientId: patient.id }
    );
    const doc = rows[0];
    if (!doc) {
      throw notFound('Documento no encontrado');
    }

    await qualitySurveyService.assertCompletedForCase(patient.id, doc.telemedicine_case_id);

    const relative = `telemedicina-doc/${String(doc.name).replace(/^\/+/, '')}`;
    return resolveLocalOrRemote(relative, path.basename(String(doc.name)));
  }

  // Otras fuentes: buscamos en el catálogo del paciente (ownership implícito).
  const payload = await buildDocumentsPayload(patient);
  const allDocs = [
    ...payload.general_documents,
    ...payload.cases.flatMap((c) => c.documents),
  ];

  const match = allDocs.find(
    (d) => d.source === source && Number(d.source_id) === sourceId
  );

  if (!match) {
    throw notFound('Documento no encontrado');
  }

  await qualitySurveyService.assertCompletedForCase(patient.id, match.case_id);

  return resolveLocalOrRemote(
    match.file_path,
    match.document_name || path.basename(match.file_path)
  );
}

module.exports = {
  buildDocumentsPayload,
  listCases,
  storeUploadedDocument,
  resolveDownload,
};
