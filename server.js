// server.js
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// ----------------- DATABASE SETUP -----------------
const db = new sqlite3.Database('marks.db');

db.run(`
  CREATE TABLE IF NOT EXISTS marks_evaluation (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_name    TEXT NOT NULL,
    project_name    TEXT NOT NULL,
    roll_number     TEXT NOT NULL,
    project_marks   INTEGER NOT NULL CHECK(project_marks BETWEEN 0 AND 30),
    project_remarks TEXT,
    created_at      TEXT DEFAULT CURRENT_TIMESTAMP
  )
`);

// ----------------- CRUD APIs -----------------

// Get all records
app.get('/api/marks', (req, res) => {
  db.all('SELECT * FROM marks_evaluation ORDER BY created_at DESC', [], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    res.json(rows);
  });
});

// Create new record
app.post('/api/marks', (req, res) => {
  const { student_name, project_name, roll_number, project_marks, project_remarks } = req.body;

  if (!student_name || !project_name || !roll_number || project_marks === undefined) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  if (project_marks < 0 || project_marks > 30) {
    return res.status(400).json({ error: 'Marks must be between 0 and 30' });
  }

  const stmt = db.prepare(`
    INSERT INTO marks_evaluation (student_name, project_name, roll_number, project_marks, project_remarks)
    VALUES (?, ?, ?, ?, ?)
  `);

  stmt.run(student_name, project_name, roll_number, project_marks, project_remarks || null, function (err) {
    if (err) return res.status(500).json({ error: 'Failed to insert record' });
    res.status(201).json({ id: this.lastID });
  });
});

// Update existing record
app.put('/api/marks/:id', (req, res) => {
  const id = req.params.id;
  const { student_name, project_name, roll_number, project_marks, project_remarks } = req.body;

  if (!student_name || !project_name || !roll_number || project_marks === undefined) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  if (project_marks < 0 || project_marks > 30) {
    return res.status(400).json({ error: 'Marks must be between 0 and 30' });
  }

  const stmt = db.prepare(`
    UPDATE marks_evaluation
    SET student_name = ?, project_name = ?, roll_number = ?, project_marks = ?, project_remarks = ?
    WHERE id = ?
  `);

  stmt.run(
    student_name,
    project_name,
    roll_number,
    project_marks,
    project_remarks || null,
    id,
    function (err) {
      if (err) return res.status(500).json({ error: 'Failed to update record' });
      if (this.changes === 0) return res.status(404).json({ error: 'Record not found' });
      res.json({ message: 'Updated successfully' });
    }
  );
});

// Delete record
app.delete('/api/marks/:id', (req, res) => {
  const id = req.params.id;

  db.run('DELETE FROM marks_evaluation WHERE id = ?', id, function (err) {
    if (err) return res.status(500).json({ error: 'Failed to delete record' });
    if (this.changes === 0) return res.status(404).json({ error: 'Record not found' });
    res.json({ message: 'Deleted successfully' });
  });
});

// ----------------- STATS API -----------------

app.get('/api/stats', (req, res) => {
  db.get(
    `
    SELECT 
      COUNT(*) AS total_students,
      AVG(project_marks) AS average_marks,
      MAX(project_marks) AS max_marks,
      MIN(project_marks) AS min_marks
    FROM marks_evaluation
  `,
    [],
    (err, row) => {
      if (err) return res.status(500).json({ error: 'Database error' });
      res.json(row);
    }
  );
});

// ----------------- CSV EXPORT -----------------

app.get('/api/export/csv', (req, res) => {
  db.all('SELECT * FROM marks_evaluation ORDER BY created_at DESC', [], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Database error' });

    const header =
      'id,student_name,roll_number,project_name,project_marks,project_remarks,created_at\n';

    const escapeVal = (value) =>
      '"' + String(value ?? '').replace(/"/g, '""') + '"';

    const lines = rows.map((r) =>
      [
        r.id,
        r.student_name,
        r.roll_number,
        r.project_name,
        r.project_marks,
        r.project_remarks,
        r.created_at,
      ]
        .map(escapeVal)
        .join(',')
    );

    const csv = header + lines.join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="marks_export.csv"'
    );
    res.send(csv);
  });
});

// ----------------- AI REMARK (REAL GEMINI) -----------------

// Node v18+ has global fetch, so we can use it directly.
app.post('/api/ai-remark', async (req, res) => {
  const { student_name, project_name, project_marks } = req.body;
  const apiKey = process.env.AI_API_KEY; // put your Gemini key in .env

  if (!apiKey) {
    return res.status(500).json({ error: 'AI API key not configured on server' });
  }

  try {
    const prompt = `
You are a teacher giving feedback on a student's project.

Student name: ${student_name}
Project title: ${project_name}
Marks awarded: ${project_marks} out of 30

Write a short remark in 1–2 sentences:
- Start with a positive comment.
- Mention one thing they can improve.
- End with encouragement.
Keep it simple and clear.
`;

    const response = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=' +
        apiKey,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      }
    );

    const data = await response.json();

    const remark =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ||
      'Good effort! Keep improving your project.';

    res.json({ remark });
  } catch (error) {
    console.error('AI Error:', error);
    res.status(500).json({ error: 'AI request failed' });
  }
});

// ----------------- START SERVER -----------------

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
