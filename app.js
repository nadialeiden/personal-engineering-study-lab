const byId = id => document.getElementById(id);
const published = globalThis.studyCatalog || [];
const uploadDialog = byId('upload-dialog');
const reader = byId('reader');
const frame = byId('study-frame');
const titleOrder = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
let uploads = [];
let database;

function setStatus(element, message) {
  element.textContent = message;
  element.hidden = !message;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('engineering-study-lab', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('studies', { keyPath: 'id', autoIncrement: true });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Study storage is blocked by another tab.'));
  });
}

function readUploads() {
  return new Promise((resolve, reject) => {
    const request = database.transaction('studies').objectStore('studies').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function saveUploads(studies) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('studies', 'readwrite');
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
    const store = transaction.objectStore('studies');
    studies.forEach(study => store.add(study));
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

function showStudy(study) {
  byId('reader-title').textContent = study.title;
  if (study.url) {
    frame.src = study.url;
  } else {
    frame.srcdoc = study.html;
  }
  reader.showModal();
}

reader.addEventListener('close', () => {
  frame.removeAttribute('srcdoc');
  frame.removeAttribute('src');
});

function renderLibrary() {
  const terms = byId('search').value.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const studies = [...uploads, ...published].filter(study => {
    const index = [study.title, study.name, study.category, study.description, study.keywords, study.text].join(' ').toLocaleLowerCase();
    return terms.every(term => index.includes(term));
  });
  const byTitle = (a, b) => titleOrder.compare(a.title, b.title);
  studies.sort(byId('sort').value === 'title' ? byTitle : (a, b) => b.added - a.added || byTitle(a, b));
  byId('study-count').textContent = `${studies.length} ${studies.length === 1 ? 'study' : 'studies'}`;
  const cards = studies.map(study => {
    const card = byId('study-card').content.cloneNode(true);
    const description = study.description;
    card.querySelector('.study-meta').textContent = [study.category || 'HTML study', study.url ? '' : 'This browser'].filter(Boolean).join(' · ');
    card.querySelector('h3').textContent = study.title;
    const summary = card.querySelector('p');
    summary.textContent = description.length > 170 ? `${description.slice(0, 167).trimEnd()}…` : description;
    summary.hidden = !description;
    const button = card.querySelector('button');
    button.setAttribute('aria-label', `Read study: ${study.title}`);
    button.addEventListener('click', () => showStudy(study));
    return card;
  });
  byId('study-list').replaceChildren(...cards);
  setStatus(byId('library-status'), studies.length ? '' : terms.length ? 'No studies match your search.' : 'Upload a study to start your library.');
}

byId('search').addEventListener('input', renderLibrary);
byId('sort').addEventListener('change', renderLibrary);
byId('upload-open').addEventListener('click', () => uploadDialog.showModal());
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));

const uploadForm = byId('upload-form');
const submit = uploadForm.querySelector('[type="submit"]');
const ready = (async () => {
  try {
    database = await openDatabase();
    uploads = await readUploads();
    renderLibrary();
    if (uploads.some(study => study.cards?.length)) deck = [];
    return true;
  } catch {
    setStatus(byId('upload-status'), 'Study storage is unavailable. Open the lab in a browser tab with site storage enabled.');
    return false;
  }
})();

uploadForm.addEventListener('submit', async event => {
  event.preventDefault();
  submit.disabled = true;
  try {
    if (!await ready) return;
    const files = [...byId('files').files];
    if (files.some(file => !/\.html?$/i.test(file.name))) {
      setStatus(byId('upload-status'), 'Choose files ending in .html or .htm.');
      return;
    }
    const studies = await Promise.all(files.map(readFile));
    await saveUploads(studies);
    uploads.push(...studies);
    if (studies.some(study => study.cards.length)) deck = [];
    byId('search').value = '';
    renderLibrary();
    uploadForm.reset();
    setStatus(byId('upload-status'), '');
    uploadDialog.close();
  } catch {
    setStatus(byId('upload-status'), 'These studies could not be saved. Check available browser storage and try again.');
  } finally {
    submit.disabled = false;
  }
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

function updateView() {
  const questions = location.hash === '#questions';
  byId('library').hidden = questions;
  byId('questions').hidden = !questions;
  for (const link of document.querySelectorAll('[data-view]')) {
    if (link.dataset.view === (questions ? 'questions' : 'library')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (questions && !previousQuestion) drawQuestion();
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

window.addEventListener('hashchange', updateView);
updateView();
updateThemeButton();
renderLibrary();
