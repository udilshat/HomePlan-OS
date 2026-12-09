import { test, expect } from '@playwright/test';
import { chromium } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const STORAGE_KEY = 'areaplan-lite-v1';
const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/n0sAAAAASUVORK5CYII=', 'base64');

async function openApp(page, url = '/') {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  await expect(page.locator('.brand-title')).toHaveText('HomePlan OS');
  return errors;
}

function minimalProject(id = 'fixture', rooms = []) {
  return { id, name: 'Синтетический объект', propertyType: 'apartment', projectArea: '30', rooms, defects: [], utilities: [], acceptance: { date: '', criteria: [] }, userUtilityTypes: [], layerVisibility: {} };
}

async function importJson(page, data) {
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#jsonFile').setInputFiles({ name: 'synthetic-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
  await page.waitForTimeout(150);
}

test('создание объекта и помещения сохраняется после перезапуска', async ({ page }) => {
  const errors = await openApp(page);
  const answers = ['Тестовый объект', '42,5', 'Тестовая комната'];
  page.on('dialog', dialog => dialog.accept(answers.shift()));
  await page.locator('[data-action="add-project"]').click();
  await expect(page.locator('h1.project-title')).toHaveText('Тестовый объект');
  await page.locator('[data-action="add-room"]').click();
  await expect(page.locator('[data-field="rect-length"]')).toBeVisible();
  await page.locator('[data-field="rect-length"]').fill('5');
  await page.locator('[data-field="rect-width"]').fill('4');
  await expect(page.locator('.result-value').first()).toContainText('20');
  await page.reload();
  await expect(page.locator('h1.project-title')).toHaveText('Тестовый объект');
  expect(errors).toEqual([]);
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
  const created = saved.projects.find(project => project.name === 'Тестовый объект');
  expect(created.rooms).toHaveLength(1);
  expect(created.rooms[0].rectangle).toMatchObject({ length: '5', width: '4' });
});

test('создание дефекта и инженерной точки сохраняет независимые записи', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-action="section"][data-section="defects"]').click();
  await page.locator('[data-action="new-defect"]').click();
  await page.locator('[data-field="defect-description"]').fill('Синтетическая проверка отделки');
  await page.locator('[data-action="save-defect"]').click();
  await expect(page.locator('.entity-card')).toContainText('Синтетическая проверка отделки');
  await page.locator('[data-action="section"][data-section="utilities"]').click();
  await page.locator('[data-action="new-utility"]').click();
  await page.locator('[data-action="save-utility"]').click();
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
  expect(saved.projects[0].defects).toHaveLength(1);
  expect(saved.projects[0].utilities).toHaveLength(1);
});

test('JSON-экспорт содержит объект и корректная копия восстанавливается', async ({ page }) => {
  await openApp(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-action="backup"]').click(),
  ]);
  const path = await download.path();
  const backup = JSON.parse(await (await import('node:fs/promises')).readFile(path, 'utf8'));
  expect(backup.appName).toBe('HomePlan OS');
  expect(backup.projects[0].name).toBe('Моя квартира');
  backup.projects[0].name = 'Восстановленный объект';
  await importJson(page, backup);
  await expect(page.locator('h1.project-title')).toHaveText('Восстановленный объект');
});

test('синтетическая фотография записывается в IndexedDB и связана с дефектом', async ({ page }) => {
  await openApp(page);
  await page.locator('[data-action="section"][data-section="defects"]').click();
  await page.locator('[data-action="new-defect"]').click();
  await page.locator('[data-field="defect-description"]').fill('Фотофиксация теста');
  await page.locator('[data-action="save-defect"]').click();
  await page.locator('[data-action="edit-defect"]').first().click();
  const photoData = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 4; canvas.height = 4;
    const context = canvas.getContext('2d'); context.fillStyle = '#224466'; context.fillRect(0, 0, 4, 4);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('[data-action="add-photo"][data-owner="defect"]').click(),
  ]);
  await fileChooser.setFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(photoData, 'base64') });
  await expect(page.locator('[data-action="view-photo"]')).toBeVisible();
  await page.locator('[data-action="save-defect"]').click();
  const media = await page.evaluate(async key => {
    const state = JSON.parse(localStorage.getItem(key));
    const project = state.projects[0], photo = project.defects[0].photos[0];
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('areaplan-lite-v1', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const blob = await new Promise((resolve, reject) => { const request = db.transaction('plans').objectStore('plans').get(`photo:${project.id}:${photo.id}`); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    db.close();
    return { photo, blobType: blob?.type, size: blob?.size };
  }, STORAGE_KEY);
  expect(media.photo.name).toBe('synthetic.png');
  expect(media.blobType).toBe('image/jpeg');
  expect(media.size).toBeGreaterThan(0);
});

test('PWA оболочка открывается повторно офлайн после установки Service Worker', async ({ page, context }) => {
  await openApp(page);
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 10_000 });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.brand-title')).toHaveText('HomePlan OS');
  await expect(page.locator('h1.project-title')).toHaveText('Моя квартира');
});

test('HP-001: повреждённая вложенная геометрия принимается и ломает повторный запуск', async ({ page }) => {
  await openApp(page);
  const backup = { version: 1.3, activeId: 'hp001', projects: [minimalProject('hp001', [{ id: 'bad-room', name: 'Синтетическая', shape: 'orthogonal', rectangle: { length: '', width: '', checks: ['', '', '', ''] }, lshape: { walls: [] }, walls: [null, null, null, null] }])] };
  await importJson(page, backup);
  const imported = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).projects.some(project => project.id === 'hp001'), STORAGE_KEY);
  expect(imported, 'fixture must be accepted before testing boot failure').toBe(true);
  await page.reload();
  const booted = await page.locator('.brand-title').isVisible().catch(() => false);
  if (!booted) test.fail(true, 'HP-001: accepted nested room data causes next launch to throw');
  expect(booted, 'malformed imported state should not prevent application boot').toBe(true);
});

test('HP-012: unsupported schema version is rejected', async ({ page }) => {
  await openApp(page);
  await importJson(page, { version: 999, activeId: 'hp012-version', projects: [minimalProject('hp012-version')] });
  const accepted = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).projects.some(project => project.id === 'hp012-version'), STORAGE_KEY);
  if (accepted) test.fail(true, 'HP-012: unsupported backup schema is accepted');
  expect(accepted, 'unsupported backup version must be rejected').toBe(false);
});

test('HP-012: repeated nested identifiers are rejected', async ({ page }) => {
  await openApp(page);
  const rooms = [
    { id: 'same-room', name: 'Комната A', shape: 'rectangle', rectangle: { length: '', width: '', checks: ['', '', '', ''] } },
    { id: 'same-room', name: 'Комната B', shape: 'rectangle', rectangle: { length: '', width: '', checks: ['', '', '', ''] } },
  ];
  await importJson(page, { version: 1.3, activeId: 'hp012-ids', projects: [minimalProject('hp012-ids', rooms)] });
  const duplicated = await page.evaluate(key => { const state = JSON.parse(localStorage.getItem(key)); const rooms = state.projects.find(project => project.id === 'hp012-ids')?.rooms || []; return rooms.length === 2 && rooms[0].id === rooms[1].id; }, STORAGE_KEY);
  if (duplicated) test.fail(true, 'HP-012: duplicate room identifiers are accepted');
  expect(duplicated, 'duplicate nested identifiers must be rejected').toBe(false);
});

test('HP-020: interruption after media commit keeps metadata and image content consistent', async () => {
  const userDataDir = await mkdtemp(join(tmpdir(), 'homeplan-hp020-'));
  const context = await chromium.launchPersistentContext(userDataDir, { headless: true, serviceWorkers: 'allow' });
  await context.addInitScript(() => {
    window.__hpTestHooks = { afterMediaCommit: async () => { localStorage.setItem('__hp020_paused', 'yes'); await new Promise(() => {}); } };
  });
  const page = await context.newPage();
  await openApp(page, '/__hp020__/index.html');
  const oldBytes = [10, 20, 30, 40], newBytes = [90, 80, 70, 60];
  const oldMeta = { id: 'same-photo', name: 'old-synthetic.png', type: 'image/png', width: 1, height: 1, original: true };
  const oldBlob = new Blob([new Uint8Array(oldBytes)], { type: 'image/png' });
  await page.evaluate(async ({ key, photo, bytes }) => {
    const state = JSON.parse(localStorage.getItem(key));
    state.projects[0].defects = [{ id: 'same-defect', description: 'Синтетический дефект', photos: [photo], history: [] }];
    localStorage.setItem(key, JSON.stringify(state));
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('areaplan-lite-v1', 1); request.onupgradeneeded = () => request.result.createObjectStore('plans'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    await new Promise((resolve, reject) => { const tx = db.transaction('plans', 'readwrite'); tx.objectStore('plans').put(new Blob([new Uint8Array(bytes)], { type: 'image/png' }), `photo:${state.projects[0].id}:${photo.id}`); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
    db.close();
  }, { key: STORAGE_KEY, photo: oldMeta, bytes: oldBytes });
  await page.reload();
  const imported = await page.evaluate(({ key, bytes }) => {
    const state = JSON.parse(localStorage.getItem(key));
    state.projects[0].defects[0].photos[0].name = 'new-synthetic.png';
    state.projects[0].defects[0].photos[0].data = `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
    return state;
  }, { key: STORAGE_KEY, bytes: newBytes });
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#jsonFile').setInputFiles({ name: 'hp020.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)) });
  await page.waitForFunction(() => localStorage.getItem('__hp020_paused') === 'yes', null, { timeout: 10_000 });
  await context.close();

  const recovered = await chromium.launchPersistentContext(userDataDir, { headless: true, serviceWorkers: 'allow' });
  const reopened = await recovered.newPage();
  await openApp(reopened, '/__hp020__/index.html');
  const observed = await reopened.evaluate(async key => {
    const state = JSON.parse(localStorage.getItem(key));
    const project = state.projects[0], photo = project.defects[0].photos[0];
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('areaplan-lite-v1', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const blob = await new Promise((resolve, reject) => { const request = db.transaction('plans').objectStore('plans').get(`photo:${project.id}:${photo.id}`); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const bytes = [...new Uint8Array(await blob.arrayBuffer())]; db.close(); return { metadataName: photo.name, bytes };
  }, STORAGE_KEY);
  const mismatch = observed.metadataName === 'old-synthetic.png' && JSON.stringify(observed.bytes) !== JSON.stringify(oldBytes);
  if (mismatch) test.fail(true, 'HP-020: interrupted recovery leaves old metadata paired with newly committed image bytes');
  expect(observed).toEqual({ metadataName: 'old-synthetic.png', bytes: oldBytes });
  await recovered.close();
  await rm(userDataDir, { recursive: true, force: true });
});
