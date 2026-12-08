const byId = id => document.getElementById(id);
const published = globalThis.studyCatalog || [];
const uploadDialog = byId('upload-dialog');
const reader = byId('reader');
const frame = byId('study-frame');
const titleOrder = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const repoFolders = new Map();
const folders = new Map();
const placements = new Map();
let uploads = [];
let database;
let currentFolder = '';
let showAll = false;
let storageLoaded = false;
let readingKey;

for (const study of published) {
  const parts = study.url.split('/').slice(1, -1);
  let parent = '';
  for (const [index, part] of parts.entries()) {
    const id = `repo:${parts.slice(0, index + 1).join('/')}`;
    repoFolders.set(id, { id, parent, name: decodeURIComponent(part) });
    parent = id;
  }
  study.folder = parent;
}

function setStatus(element, message) {
  element.textContent = message;
  element.hidden = !message;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('engineering-study-lab', 2);
    request.onupgradeneeded = event => {
      const db = request.result;
      if (event.oldVersion < 1) db.createObjectStore('studies', { keyPath: 'id', autoIncrement: true });
      const directory = db.createObjectStore('folders', { keyPath: 'id' });
      directory.createIndex('name-in-parent', ['parent', 'nameKey'], { unique: true });
      db.createObjectStore('placements', { keyPath: 'study' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Study storage is blocked by another tab.'));
  });
}

function readRecords(store) {
  return new Promise((resolve, reject) => {
    const request = database.transaction(store).objectStore(store).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function writeRecords(name, records) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(name, 'readwrite');
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
    const store = transaction.objectStore(name);
    for (const record of records) {
      const request = store.put(record);
      if (name === 'studies') request.onsuccess = () => { record.id = request.result; };
    }
  });
}

const clean = text => (text || '').replace(/\s+/g, ' ').trim();

async function readFile(file) {
  const html = await file.text();
  const template = document.createElement('template');
  template.innerHTML = html;
  const content = template.content;
  const meta = name => clean(content.querySelector(`meta[name="${name}" i]`)?.getAttribute('content'));
  const category = meta('study-category');
  const description = meta('description') || clean(content.querySelector('.lead, main p, p')?.textContent);
  const title = clean(content.querySelector('h1')?.textContent) || clean(content.querySelector('title')?.textContent) || file.name.replace(/\.html?$/i, '');
  let cards = [];
  try {
    const data = JSON.parse(content.querySelector('script#study-questions[type="application/json"]')?.textContent || '[]');
    if (Array.isArray(data)) {
      cards = data.filter(card => typeof card?.question === 'string' && typeof card?.answer === 'string')
        .map(card => ({ question: clean(card.question), answer: clean(card.answer) }))
        .filter(card => card.question && card.answer);
    }
  } catch { /* The study is still readable when optional card data is invalid. */ }
  content.querySelectorAll('script, style, template, noscript').forEach(element => element.remove());
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  const text = [];
  while (walker.nextNode()) text.push(walker.currentNode.textContent);
  return { title, description, category, keywords: meta('keywords'), text: clean(text.join(' ')), name: file.name, added: Date.now(), html, cards };
}

function clearReader() {
  readingKey = undefined;
  frame.hidden = true;
  frame.removeAttribute('srcdoc');
  frame.removeAttribute('src');
  byId('outline').hidden = true;
  byId('outline-list').replaceChildren();
}

function getFolder(id) {
  return folders.get(id) || repoFolders.get(id);
}

function folderTrail(id) {
  const trail = [];
  for (let folder = getFolder(id); folder; folder = getFolder(folder.parent)) trail.unshift(folder);
  return trail;
}

const folderPath = id => folderTrail(id).map(folder => folder.name).join(' / ');
const folderLink = id => id ? `#library/${encodeURIComponent(id)}` : '#library';
const studyKey = study => study.url ? `published:${study.url}` : `local:${study.id}`;
const studyLink = study => `#study/${encodeURIComponent(studyKey(study))}`;
const getStudies = () => [...uploads, ...published];

function studyFolder(study) {
  const id = placements.get(studyKey(study)) ?? study.folder;
  return getFolder(id) ? id : '';
}

function showStudy(key) {
  const study = getStudies().find(entry => studyKey(entry) === key);
  if (!study) {
    if (readingKey) clearReader();
    byId('reader-title').textContent = 'Study';
    byId('reader-back').href = '#library';
    setStatus(byId('reader-status'), storageLoaded ? 'This study is unavailable in this library.' : 'Loading study…');
    return;
  }
  const folder = studyFolder(study);
  byId('reader-back').href = folderLink(folder);
  byId('reader-back').textContent = folder ? 'Back to folder' : 'Back to library';
  byId('reader-title').textContent = study.title;
  setStatus(byId('reader-status'), '');
  if (key === readingKey) return;
  if (readingKey) clearReader();
  readingKey = key;
  frame.title = study.title;
  frame.hidden = false;
  if (study.url) frame.src = study.url;
  else {
    const script = new URL('reader-outline.js', location.href).href;
    frame.srcdoc = `${study.html}\n<script src="${script}"></script>`;
  }
}

function renderOutline(sections) {
  const outline = byId('outline');
  const buttons = sections.map(section => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.section = section.id;
    button.classList.toggle('outline-subsection', section.nested);
    button.textContent = section.label;
    button.addEventListener('click', () => {
      frame.contentWindow.postMessage({ type: 'lab:outline-jump', id: section.id }, '*');
      if (matchMedia('(max-width: 680px)').matches) {
        outline.open = false;
        outline.querySelector('summary').focus();
      }
    });
    return button;
  });
  byId('outline-list').replaceChildren(...buttons);
  outline.open = !matchMedia('(max-width: 680px)').matches;
  outline.hidden = !buttons.length;
  if (buttons.length) frame.contentWindow.postMessage({ type: 'lab:outline-presented' }, '*');
}

frame.addEventListener('load', () => {
  if (readingKey) frame.contentWindow.postMessage({ type: 'lab:outline-request' }, '*');
});

window.addEventListener('message', event => {
  if (!readingKey || event.source !== frame.contentWindow) return;
  const message = event.data;
  if (message?.type === 'lab:outline' && Array.isArray(message.sections)) {
    renderOutline(message.sections.filter(section => typeof section?.id === 'string' && typeof section.label === 'string'));
  }
  if (message?.type === 'lab:outline-active') {
    for (const button of byId('outline-list').children) {
      if (button.dataset.section === message.id) button.setAttribute('aria-current', 'location');
      else button.removeAttribute('aria-current');
    }
  }
});

function renderBreadcrumbs() {
  const breadcrumbs = byId('breadcrumbs');
  const route = folderTrail(currentFolder);
  if (showAll) route.push({ name: 'All studies' });
  breadcrumbs.hidden = !route.length;
  if (!route.length) return;
  const crumbs = [{ id: '', name: 'Study library' }, ...route].map((folder, index) => {
    const current = index === route.length;
    const crumb = document.createElement(current ? 'span' : 'a');
    crumb.textContent = folder.name;
    if (current) crumb.setAttribute('aria-current', 'page');
    else crumb.href = folderLink(folder.id);
    return crumb;
  });
  breadcrumbs.replaceChildren(...crumbs);
}

function renderLibrary() {
  const terms = byId('search').value.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = text => terms.every(term => text.includes(term));
  const allStudies = getStudies();
  const studies = allStudies.filter(study => {
    const folder = studyFolder(study);
    if (!terms.length) return showAll || folder === currentFolder;
    const index = [study.title, study.name, study.category, study.description, study.keywords, study.text, folderPath(folder)];
    return matches(index.join(' ').toLocaleLowerCase());
  });

  const counts = new Map();
  for (const study of allStudies) {
    const folder = studyFolder(study);
    for (const { id } of folderTrail(folder)) counts.set(id, (counts.get(id) || 0) + 1);
  }
  const visibleFolders = [...repoFolders.values(), ...folders.values()]
    .filter(folder => terms.length ? matches(folderPath(folder.id).toLocaleLowerCase()) :
      !showAll && (getFolder(folder.parent) ? folder.parent : '') === currentFolder)
    .sort((a, b) => titleOrder.compare(a.name, b.name));
  byId('folders-section').hidden = !visibleFolders.length;
  byId('folder-list').replaceChildren(...visibleFolders.map(folder => {
    const card = byId('folder-card').content.cloneNode(true);
    const count = counts.get(folder.id) || 0;
    card.querySelector('a').href = folderLink(folder.id);
    card.querySelector('strong').textContent = terms.length ? folderPath(folder.id) : folder.name;
    card.querySelector('small').textContent = `${count} ${count === 1 ? 'study' : 'studies'}`;
    return card;
  }));

  renderBreadcrumbs();
  byId('library-title').textContent = showAll ? 'All studies' : getFolder(currentFolder)?.name || 'Study library';
  byId('folder-rename').hidden = !folders.has(currentFolder);
  byId('studies-title').textContent = terms.length ? 'Matching studies' : 'Studies';
  byId('all-studies').hidden = showAll || Boolean(terms.length) || studies.length === allStudies.length;
  const byTitle = (a, b) => titleOrder.compare(a.title, b.title);
  studies.sort(byId('sort').value === 'title' ? byTitle : (a, b) => b.added - a.added || byTitle(a, b));
  byId('study-count').textContent = `${studies.length} ${studies.length === 1 ? 'study' : 'studies'}`;
  const cards = studies.map(study => {
    const card = byId('study-card').content.cloneNode(true);
    card.querySelector('.study-meta').textContent = study.category || 'HTML study';
    const link = card.querySelector('.read-study');
    link.textContent = study.title;
    link.href = studyLink(study);
    const summary = card.querySelector('p');
    summary.textContent = study.description;
    summary.hidden = !study.description;
    card.querySelector('.study-path').textContent = folderPath(studyFolder(study)) || (study.url ? 'Library' : 'This browser');
    const button = card.querySelector('button');
    button.setAttribute('aria-label', `Move ${study.title}`);
    button.addEventListener('click', () => openMove(study));
    return card;
  });
  byId('study-list').replaceChildren(...cards);
  const emptyMessage = terms.length ? 'No studies match your search.' :
    currentFolder ? 'This folder has no studies yet. Upload a study here or move one from your library.' : 'Upload a study or browse a folder to start reading.';
  setStatus(byId('library-status'), studies.length ? '' : emptyMessage);
}

byId('search').addEventListener('input', renderLibrary);
byId('sort').addEventListener('change', renderLibrary);
let uploadFolder = '';
byId('upload-open').addEventListener('click', () => {
  uploadFolder = currentFolder;
  byId('upload-destination').textContent = folderPath(uploadFolder) || 'Study library';
  uploadDialog.showModal();
});
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));

const uploadForm = byId('upload-form');
const ready = (async () => {
  try {
    database = await openDatabase();
    const [storedStudies, storedFolders, storedPlacements] = await Promise.all([
      readRecords('studies'), readRecords('folders'), readRecords('placements'),
    ]);
    uploads = storedStudies;
    for (const folder of storedFolders) folders.set(folder.id, folder);
    for (const { study, folder } of storedPlacements) placements.set(study, folder);
    if (uploads.some(study => study.cards?.length)) deck = [];
    return true;
  } catch {
    return false;
  } finally {
    storageLoaded = true;
    updateView(false);
  }
})();

async function saveForm(form, statusId, fallback, operation) {
  const submit = form.querySelector('[type="submit"]');
  const status = byId(statusId);
  submit.disabled = true;
  setStatus(status, '');
  try {
    if (await ready) await operation(status);
    else setStatus(status, 'Library storage is unavailable. Close any other Lab tabs and reload this page.');
  } catch (error) {
    setStatus(status, error?.name === 'ConstraintError' ? 'A folder with that name already exists here.' : fallback);
  } finally {
    submit.disabled = false;
  }
}

uploadForm.addEventListener('submit', event => {
  event.preventDefault();
  saveForm(uploadForm, 'upload-status', 'These studies could not be saved. Check available browser storage and try again.', async status => {
    const files = [...byId('files').files];
    if (files.some(file => !/\.html?$/i.test(file.name))) {
      setStatus(status, 'Choose files ending in .html or .htm.');
      return;
    }
    const studies = await Promise.all(files.map(readFile));
    studies.forEach(study => { study.folder = uploadFolder; });
    await writeRecords('studies', studies);
    uploads.push(...studies);
    if (studies.some(study => study.cards.length)) deck = [];
    byId('search').value = '';
    renderLibrary();
    uploadForm.reset();
    uploadDialog.close();
  });
});

const folderDialog = byId('folder-dialog');
const folderForm = byId('folder-form');
let editingFolder;
let folderParent = '';

function openFolderForm(folder) {
  editingFolder = folder;
  folderParent = folder ? folder.parent : currentFolder;
  byId('folder-dialog-title').textContent = folder ? 'Rename folder' : 'New folder';
  folderForm.querySelector('[type="submit"]').textContent = folder ? 'Save name' : 'Create folder';
  byId('folder-destination').textContent = folderPath(folderParent) || 'Study library';
  byId('folder-name').value = folder?.name || '';
  setStatus(byId('folder-status'), '');
  folderDialog.showModal();
}

byId('folder-open').addEventListener('click', () => openFolderForm());
byId('folder-rename').addEventListener('click', () => openFolderForm(folders.get(currentFolder)));
folderForm.addEventListener('submit', event => {
  event.preventDefault();
  saveForm(folderForm, 'folder-status', 'The folder could not be saved. Try again.', async status => {
    const name = clean(byId('folder-name').value);
    if (!name || /[/\\]/.test(name) || name === '.' || name === '..') {
      setStatus(status, 'Enter a folder name without slashes.');
      return;
    }
    const id = editingFolder?.id || `local:${crypto.randomUUID()}`;
    const parent = getFolder(folderParent) ? folderParent : '';
    const nameKey = name.toLowerCase();
    if ([...repoFolders.values(), ...folders.values()].some(folder =>
      folder.id !== id && (getFolder(folder.parent) ? folder.parent : '') === parent && folder.name.toLowerCase() === nameKey)) {
      setStatus(status, 'A folder with that name already exists here.');
      return;
    }
    const folder = { id, name, parent, nameKey };
    await writeRecords('folders', [folder]);
    folders.set(id, folder);
    folderDialog.close();
    byId('search').value = '';
    if (currentFolder === id) renderLibrary();
    else location.hash = folderLink(id);
  });
});

const moveDialog = byId('move-dialog');
const moveForm = byId('move-form');
let movingKey;

function openMove(study) {
  movingKey = studyKey(study);
  byId('move-study-title').textContent = study.title;
  const options = [...repoFolders.keys(), ...folders.keys()].map(id => new Option(folderPath(id), id));
  options.sort((a, b) => titleOrder.compare(a.text, b.text));
  byId('move-destination').replaceChildren(new Option('Study library', ''), ...options);
  byId('move-destination').value = studyFolder(study);
  setStatus(byId('move-status'), '');
  moveDialog.showModal();
}

moveForm.addEventListener('submit', event => {
  event.preventDefault();
  saveForm(moveForm, 'move-status', 'The study could not be moved. Try again.', async () => {
    const folder = byId('move-destination').value;
    await writeRecords('placements', [{ study: movingKey, folder }]);
    placements.set(movingKey, folder);
    moveDialog.close();
    renderLibrary();
    setStatus(byId('library-message'), `Study moved to ${folderPath(folder) || 'Study library'}.`);
  });
});

const starterQuestions = [
  ['What does vLLM optimize when serving a language model?', 'It manages GPU memory and schedules requests to serve more tokens and concurrent users efficiently. The model weights stay the same.'],
  ['What happens in prefill, and what happens in decode?', 'Prefill processes the input prompt and builds the KV cache. Decode uses that cache and generates output one token per sequence at each step.'],
  ['What does the KV cache save during generation?', 'It stores attention keys and values for previous tokens so the model can reuse them at later decode steps.'],
  ['How does PagedAttention help manage GPU memory?', 'It stores sequences’ KV data in blocks that can be allocated as needed and mapped to noncontiguous locations in GPU memory.'],
  ['Why can continuous batching serve more requests than static batching?', 'The scheduler can replace completed requests with waiting requests between generation steps, keeping more of the batch active.'],
  ['What work can prefix caching save?', 'When requests share the same token prefix, the engine can reuse cached key and value blocks for that prefix instead of recomputing them.'],
  ['What do TTFT and TPOT measure?', 'TTFT is time to first token. TPOT is time per output token after the first token.'],
  ['How do you estimate GPU cost per million output tokens?', 'Multiply hourly GPU cost by one million, then divide by sustained output tokens per second times 3,600.'],
].map(([question, answer]) => ({ question, answer, topic: 'vLLM · LLM systems' }));

let deck = [];
let previousQuestion;
let drawn = 0;
let deckSize = 0;

function drawQuestion() {
  if (!deck.length) {
    deck = [...starterQuestions, ...[...published, ...uploads].flatMap(study =>
      (study.cards || []).map(card => ({ ...card, topic: study.category || study.title })))];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const end = deck.length - 1;
    if (deck[end].question === previousQuestion) {
      const swap = deck.findIndex(card => card.question !== previousQuestion);
      [deck[end], deck[swap]] = [deck[swap], deck[end]];
    }
    drawn = 0;
    deckSize = deck.length;
  }
  const card = deck.pop();
  previousQuestion = card.question;
  byId('question-topic').textContent = card.topic;
  byId('question-progress').textContent = `Card ${++drawn} of ${deckSize}`;
  byId('question-text').textContent = card.question;
  byId('answer-text').textContent = card.answer;
  setAnswer(false);
}

function setAnswer(visible) {
  byId('answer').hidden = !visible;
  byId('reveal').setAttribute('aria-expanded', String(visible));
  byId('reveal').textContent = visible ? 'Hide answer' : 'Reveal answer';
}

byId('reveal').addEventListener('click', () => setAnswer(byId('answer').hidden));
byId('next').addEventListener('click', drawQuestion);

function updateView(focusHeading = true) {
  const [page, segment] = location.hash.slice(1).split('/');
  let id = '';
  try { id = decodeURIComponent(segment || ''); } catch { /* Keep the default for malformed links. */ }
  const questions = page === 'questions';
  const reading = page === 'study';
  byId('library').hidden = questions || reading;
  byId('questions').hidden = !questions;
  reader.hidden = !reading;
  document.body.classList.toggle('reading', reading);
  for (const link of document.querySelectorAll('[data-view]')) {
    if (link.dataset.view === (questions ? 'questions' : 'library')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (reading) {
    showStudy(id);
  } else if (readingKey) {
    clearReader();
  }
  if (questions && !previousQuestion) drawQuestion();
  if (!questions && !reading) {
    const nextFolder = getFolder(id) ? id : '';
    if (currentFolder !== nextFolder || showAll !== (page === 'all')) byId('search').value = '';
    currentFolder = nextFolder;
    showAll = page === 'all';
    document.querySelector('.hero').hidden = Boolean(currentFolder) || showAll;
    renderLibrary();
  }
  const heading = byId(reading ? 'reader-title' : questions ? 'questions-title' : 'library-title');
  document.title = reading || questions || currentFolder || showAll ? `${heading.textContent} | Engineering Study Lab` : 'Engineering Study Lab';
  if (focusHeading) {
    window.scrollTo(0, 0);
    heading.focus({ preventScroll: true });
  }
}

const themeToggle = byId('theme');
function updateThemeButton() {
  const dark = document.documentElement.dataset.theme === 'dark';
  themeToggle.setAttribute('aria-pressed', String(dark));
  themeToggle.firstElementChild.textContent = dark ? '☀' : '☾';
}

themeToggle.addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('lab-theme', theme); } catch { /* Apply the theme for this visit. */ }
  updateThemeButton();
});

window.addEventListener('hashchange', () => {
  setStatus(byId('library-message'), '');
  updateView();
});
updateView(false);
updateThemeButton();
