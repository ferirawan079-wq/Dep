const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const axios = require('axios');
require('dotenv').config();

const app = express();
const upload = multer({ dest: 'uploads/' });

app.use(express.static('public'));

// Helper: recursively collect files from extracted folder
function walk(dir) {
  const files = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      files.push(...walk(full));
    } else if (ent.isFile()) {
      files.push(full);
    }
  }
  return files;
}

app.post('/deploy', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, error: 'File ZIP tidak ditemukan' });
    const projectName = (req.body.name || 'feryydevv-site').replace(/[^a-z0-9\-\.]/gi, '-').toLowerCase();

    // unzip the uploaded file
    const zipPath = req.file.path;
    const tmpDir = path.join('uploads', req.file.filename + '_extracted');
    fs.mkdirSync(tmpDir, { recursive: true });
    const zip = new AdmZip(zipPath);
    zip.extractAllTo(tmpDir, true);

    // collect files and prepare payload for Vercel
    const filePaths = walk(tmpDir);
    const files = [];
    for (const fp of filePaths) {
      const rel = path.relative(tmpDir, fp).replace(/\\\\/g, '/');
      const data = fs.readFileSync(fp);
      files.push({ file: rel, data: data.toString('base64') });
    }

    // clean up extracted files and uploaded zip
    try { fs.unlinkSync(zipPath); } catch(e) {}
    // Note: we'll remove tmpDir after deployment response is received

    if (!process.env.VERCEL_TOKEN) {
      return res.status(500).json({ success: false, error: 'VERCEL_TOKEN belum diisi di .env' });
    }

    // send deployment request to Vercel API
    const payload = {
      name: projectName,
      files: files,
      target: 'production'
    };

    const vercelRes = await axios.post('https://api.vercel.com/v13/deployments', payload, {
      headers: {
        Authorization: `Bearer ${process.env.VERCEL_TOKEN}`,
        'Content-Type': 'application/json'
      },
      timeout: 120000
    });

    // remove extracted folder
    fs.rmSync(tmpDir, { recursive: true, force: true });

    if (vercelRes.data && vercelRes.data.url) {
      return res.json({ success: true, url: 'https://' + vercelRes.data.url });
    } else {
      return res.status(500).json({ success: false, error: vercelRes.data });
    }
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, error: err.toString(), details: err.response ? err.response.data : undefined });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server berjalan di http://localhost:${PORT}`));
