const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repositoryRoot = path.resolve(__dirname, '..');
const repositoryDatabaseDirectory = path.join(repositoryRoot, 'database');
const runKey = crypto.createHash('sha256').update(repositoryRoot).digest('hex').slice(0, 20);
const statePath = path.join(os.tmpdir(), `monpilot-test-database-${runKey}.json`);

function hashDirectory(directory) {
  const hash = crypto.createHash('sha256');

  function visit(currentPath, relativePath) {
    const entries = fs.readdirSync(currentPath, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));

    for (const entry of entries) {
      const childPath = path.join(currentPath, entry.name);
      const childRelativePath = path.join(relativePath, entry.name).replace(/\\/g, '/');
      if (entry.isSymbolicLink()) {
        hash.update(`link:${childRelativePath}\0${fs.readlinkSync(childPath)}\0`);
      } else if (entry.isDirectory()) {
        hash.update(`directory:${childRelativePath}\0`);
        visit(childPath, childRelativePath);
      } else {
        hash.update(`file:${childRelativePath}\0`);
        hash.update(fs.readFileSync(childPath));
        hash.update('\0');
      }
    }
  }

  if (!fs.existsSync(directory)) return hash.update('missing').digest('hex');
  visit(directory, '');
  return hash.digest('hex');
}

function readState() {
  return JSON.parse(fs.readFileSync(statePath, 'utf8'));
}

function beginRun() {
  if (fs.existsSync(statePath)) {
    throw new Error(`A prior test database guard state still exists: ${statePath}`);
  }
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'monpilot-test-database-'));
  const dataDirectory = path.join(temporaryDirectory, 'data');
  fs.mkdirSync(dataDirectory, { recursive: true });
  const state = {
    temporaryDirectory,
    dataDirectory,
    databaseFile: path.join(dataDirectory, 'school.json'),
    financeDatabaseFile: path.join(dataDirectory, 'finance.sqlite'),
    beforeHash: hashDirectory(repositoryDatabaseDirectory),
  };
  fs.writeFileSync(statePath, JSON.stringify(state), { flag: 'wx' });
  console.log(`database/ snapshot before tests: ${state.beforeHash}`);
}

function finishRun() {
  const state = readState();
  const afterHash = hashDirectory(repositoryDatabaseDirectory);
  const changed = state.beforeHash !== afterHash;

  fs.rmSync(state.temporaryDirectory, { recursive: true, force: true });
  fs.rmSync(statePath, { force: true });

  if (changed) {
    throw new Error(`Tests changed repository database/ contents: before=${state.beforeHash} after=${afterHash}`);
  }
  console.log(`database/ unchanged after tests: ${afterHash}`);
}

function configureTestProcess() {
  const state = readState();
  process.env.DATA_DIR = state.dataDirectory;
  process.env.DATABASE_FILE = state.databaseFile;
  process.env.FINANCE_DATABASE_FILE = state.financeDatabaseFile;
  process.env.MONPILOT_TEST_DATABASE_HASH = state.beforeHash;
}

const scriptInvokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (scriptInvokedDirectly && process.argv[2] === 'before') {
  beginRun();
} else if (scriptInvokedDirectly && process.argv[2] === 'after') {
  finishRun();
} else {
  configureTestProcess();
}

module.exports = { hashDirectory, repositoryDatabaseDirectory };
