const axios = require('axios');
const { PDFParse } = require('pdf-parse');
const mammoth = require('mammoth');

// Common skill keywords - neenga வேணும்னா இன்னும் add பண்ணலாம்
const SKILL_KEYWORDS = [
  'javascript', 'python', 'java', 'c++', 'c', 'react', 'node.js', 'node',
  'express', 'mongodb', 'mysql', 'sql', 'html', 'css', 'aws', 'docker',
  'kubernetes', 'git', 'github', 'machine learning', 'data science',
  'django', 'flask', 'php', 'angular', 'vue', 'typescript', 'android',
  'flutter', 'kotlin', 'swift', 'c#', '.net', 'spring boot', 'linux',
  'excel', 'tableau', 'power bi', 'r programming', 'tensorflow', 'pytorch',
  'nlp', 'devops', 'jenkins', 'rest api', 'graphql', 'firebase'
];

// Ore skill-a pala maathiri ezhuthuvanga
const ALIASES = {
  'node': 'node.js', 'nodejs': 'node.js', 'reactjs': 'react', 'react.js': 'react',
  'expressjs': 'express', 'express.js': 'express', 'vuejs': 'vue', 'vue.js': 'vue',
  'angularjs': 'angular', 'mongo db': 'mongodb', 'springboot': 'spring boot',
  'js': 'javascript', 'ml': 'machine learning', 'powerbi': 'power bi'
};

function normalizeSkill(skill) {
  const s = String(skill).trim().toLowerCase();
  return ALIASES[s] || s;
}

function parseSkillList(value) {
  return [...new Set(String(value || '').split(/[,;\n]/).map(normalizeSkill).filter(Boolean))];
}

// Muzhu word match mattum ("javascript" irundha "java" nu eduka koodathu)
function findSkills(text) {
  const lower = text.toLowerCase();
  const words = [...SKILL_KEYWORDS, ...Object.keys(ALIASES).filter(a => a !== 'js' && a !== 'ml')];
  const found = words.filter(word => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const before = word === 'c' ? '(?<![a-z0-9+#.&-])' : '(?<![a-z0-9+#])';
    const after = word === 'c' ? '(?![a-z0-9+#.&-])' : '(?![a-z0-9+#])';
    return new RegExp(before + escaped + after).test(lower);
  });
  return [...new Set(found.map(normalizeSkill))];
}

// Share link-a direct download link-a mathum
function toDownloadUrl(url) {
  let m = url.match(/docs\.google\.com\/document\/d\/([\w-]+)/);
  if (m) return `https://docs.google.com/document/d/${m[1]}/export?format=pdf`;
  m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:.*&)?id=)([\w-]+)/);
  if (m) return `https://drive.google.com/uc?export=download&id=${m[1]}`;
  if (url.includes('dropbox.com')) return url.replace('dl=0', 'dl=1');
  return url;
}

async function readResumeText(buffer) {
  const start = buffer.subarray(0, 4).toString();
  if (start === '%PDF') {
    const parser = new PDFParse({ data: buffer });
    try {
      return (await parser.getText()).text;
    } finally {
      await parser.destroy();
    }
  }
  if (start.startsWith('PK')) return (await mammoth.extractRawText({ buffer })).value;
  throw new Error('PDF/Word file illa. Link-a "Anyone with the link" nu share pannunga');
}

async function extractSkillsFromResume(resumeUrl) {
  if (!resumeUrl) return { skills: [] };
  if (!/^https?:\/\//i.test(resumeUrl)) return { skills: [], error: 'http link illa' };

  try {
    const response = await axios.get(toDownloadUrl(resumeUrl), {
      responseType: 'arraybuffer',
      timeout: 20000,
      maxContentLength: 10 * 1024 * 1024
    });
    const text = await readResumeText(Buffer.from(response.data));
    if (!text.trim()) return { skills: [], error: 'resume la text illa (scanned image)' };
    return { skills: findSkills(text) };
  } catch (error) {
    console.log('Skill extraction failed for:', resumeUrl, '-', error.message);
    return { skills: [], error: error.message };
  }
}

module.exports = { extractSkillsFromResume, parseSkillList, normalizeSkill, findSkills, toDownloadUrl, SKILL_KEYWORDS };
