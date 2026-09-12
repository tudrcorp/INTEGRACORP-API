// Almacén de eventos de webhooks Mailchimp (Marketing + Mandrill).
// Archivo JSON en STORAGE_ROOT para sobrevivir reinicios del proceso.
const fs = require('fs');
const path = require('path');
const env = require('../config/env');

const FILE_NAME = 'mailchimp-events.json';
const MAX_EVENTS = 5000;

function storePath() {
  return path.join(env.storage.root, FILE_NAME);
}

function ensureDir() {
  fs.mkdirSync(env.storage.root, { recursive: true });
}

function readAll() {
  try {
    const raw = fs.readFileSync(storePath(), 'utf8');
    const parsed = JSON.parse(raw);

    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(events) {
  ensureDir();
  const trimmed = events.slice(-MAX_EVENTS);
  fs.writeFileSync(storePath(), JSON.stringify(trimmed), 'utf8');
  return trimmed;
}

function append(event) {
  const events = readAll();
  events.push(event);
  writeAll(events);
  return event;
}

function appendMany(events) {
  if (!Array.isArray(events) || events.length === 0) {
    return [];
  }

  const stored = readAll();
  stored.push(...events);
  writeAll(stored);
  return events;
}

function forCampaign(campaignId) {
  if (!campaignId) {
    return [];
  }

  return readAll().filter((event) => String(event.campaign_id || '') === String(campaignId));
}

function forEmail(email) {
  const needle = String(email || '').trim().toLowerCase();

  if (!needle) {
    return [];
  }

  return readAll().filter(
    (event) => String(event.email || '').trim().toLowerCase() === needle
  );
}

module.exports = {
  append,
  appendMany,
  forCampaign,
  forEmail,
  readAll,
};
