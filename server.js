const express = require("express");
const path = require("path");
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "CAMBIA_ESTA_CLAVE_EN_PRODUCCION";

const db = new Database(path.join(__dirname, "s2k.db"));
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  level INTEGER NOT NULL DEFAULT 0,
  can_manage_users INTEGER NOT NULL DEFAULT 0,
  can_manage_logs INTEGER NOT NULL DEFAULT 0,
  can_view_all_logs INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  discord TEXT DEFAULT '',
  role_id INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (role_id) REFERENCES roles(id)
);

CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_user_id INTEGER,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);
`);

const defaultRoles = [
  ["Usuario", 10, 0, 1, 0],
  ["Moderador", 50, 0, 1, 1],
  ["Administrador", 90, 1, 1, 1],
  ["Fundador", 100, 1, 1, 1]
];

const roleInsert = db.prepare(`
  INSERT OR IGNORE INTO roles
  (name, level, can_manage_users, can_manage_logs, can_view_all_logs)
  VALUES (?, ?, ?, ?, ?)
`);
for (const role of defaultRoles) roleInsert.run(...role);

const adminExists = db.prepare("SELECT id FROM users WHERE username = ?").get("admin");
if (!adminExists) {
  const adminRole = db.prepare("SELECT id FROM roles WHERE name = 'Administrador'").get();
  const hash = bcrypt.hashSync("s2k2026", 12);
  db.prepare(`
    INSERT INTO users (username, password_hash, display_name, role_id)
    VALUES (?, ?, ?, ?)
  `).run("admin", hash, "Administrador", adminRole.id);
}

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

function signUser(user) {
  return jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: "8h" });
}

function auth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "No autenticado" });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.prepare(`
      SELECT u.id, u.username, u.display_name, u.discord, u.active,
             r.id AS role_id, r.name AS role_name, r.level,
             r.can_manage_users, r.can_manage_logs, r.can_view_all_logs
      FROM users u JOIN roles r ON r.id = u.role_id
      WHERE u.id = ? AND u.active = 1
    `).get(payload.id);

    if (!user) return res.status(401).json({ error: "Usuario inválido" });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: "Token inválido o expirado" });
  }
}

function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user || !req.user[permission]) {
      return res.status(403).json({ error: "Sin permisos" });
    }
    next();
  };
}

function audit(actor, action, targetType = null, targetId = null) {
  db.prepare(`
    INSERT INTO audit_log (actor_user_id, action, target_type, target_id)
    VALUES (?, ?, ?, ?)
  `).run(actor?.id ?? null, action, targetType, targetId);
}

// Login
app.post("/api/auth/login", (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: "Faltan datos" });

  const user = db.prepare(`
    SELECT u.*, r.name AS role_name
    FROM users u JOIN roles r ON r.id = u.role_id
    WHERE u.username = ? AND u.active = 1
  `).get(username.trim());

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: "Usuario o contraseña incorrectos" });
  }

  const token = signUser(user);
  audit(user, "LOGIN");
  res.json({ token });
});

app.get("/api/auth/me", auth, (req, res) => {
  res.json({ user: req.user });
});

// Usuarios
app.get("/api/users", auth, requirePermission("can_manage_users"), (req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.discord, u.active,
           r.id AS role_id, r.name AS role_name, r.level
    FROM users u JOIN roles r ON r.id = u.role_id
    ORDER BY r.level DESC, u.display_name ASC
  `).all();
  res.json(users);
});

app.post("/api/users", auth, requirePermission("can_manage_users"), (req, res) => {
  const { username, password, display_name, discord = "", role_id } = req.body;
  if (!username || !password || !display_name || !role_id) {
    return res.status(400).json({ error: "Completa todos los campos obligatorios" });
  }

  try {
    const hash = bcrypt.hashSync(password, 12);
    const result = db.prepare(`
      INSERT INTO users (username, password_hash, display_name, discord, role_id)
      VALUES (?, ?, ?, ?, ?)
    `).run(username.trim(), hash, display_name.trim(), discord, Number(role_id));

    audit(req.user, "CREATE_USER", "user", result.lastInsertRowid);
    res.status(201).json({ id: result.lastInsertRowid });
  } catch {
    res.status(400).json({ error: "No se pudo crear el usuario (¿username repetido?)" });
  }
});

app.patch("/api/users/:id", auth, requirePermission("can_manage_users"), (req, res) => {
  const id = Number(req.params.id);
  const { display_name, discord, role_id, active, password } = req.body;
  const user = db.prepare("SELECT id FROM users WHERE id = ?").get(id);
  if (!user) return res.status(404).json({ error: "Usuario no encontrado" });

  if (display_name !== undefined || discord !== undefined || role_id !== undefined || active !== undefined) {
    db.prepare(`
      UPDATE users
      SET display_name = COALESCE(?, display_name),
          discord = COALESCE(?, discord),
          role_id = COALESCE(?, role_id),
          active = COALESCE(?, active)
      WHERE id = ?
    `).run(display_name ?? null, discord ?? null, role_id ?? null,
           active === undefined ? null : Number(Boolean(active)), id);
  }

  if (password) {
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?")
      .run(bcrypt.hashSync(password, 12), id);
  }

  audit(req.user, "UPDATE_USER", "user", id);
  res.json({ ok: true });
});

// Roles
app.get("/api/roles", auth, (req, res) => {
  res.json(db.prepare("SELECT * FROM roles ORDER BY level DESC").all());
});

// Bitácoras
app.get("/api/logs", auth, (req, res) => {
  const ownOnly = !req.user.can_view_all_logs;
  const rows = ownOnly
    ? db.prepare(`
        SELECT l.*, u.username, u.display_name, r.name AS role_name
        FROM logs l
        JOIN users u ON u.id = l.user_id
        JOIN roles r ON r.id = u.role_id
        WHERE l.user_id = ?
        ORDER BY l.created_at DESC
      `).all(req.user.id)
    : db.prepare(`
        SELECT l.*, u.username, u.display_name, r.name AS role_name
        FROM logs l
        JOIN users u ON u.id = l.user_id
        JOIN roles r ON r.id = u.role_id
        ORDER BY l.created_at DESC
      `).all();

  res.json(rows);
});

app.post("/api/logs", auth, requirePermission("can_manage_logs"), (req, res) => {
  const { title, content } = req.body;
  if (!title || !content) return res.status(400).json({ error: "Título y contenido son obligatorios" });

  const result = db.prepare(`
    INSERT INTO logs (user_id, title, content)
    VALUES (?, ?, ?)
  `).run(req.user.id, title.trim(), content.trim());

  audit(req.user, "CREATE_LOG", "log", result.lastInsertRowid);
  res.status(201).json({ id: result.lastInsertRowid });
});

app.patch("/api/logs/:id", auth, requirePermission("can_manage_logs"), (req, res) => {
  const id = Number(req.params.id);
  const log = db.prepare("SELECT * FROM logs WHERE id = ?").get(id);
  if (!log) return res.status(404).json({ error: "Bitácora no encontrada" });

  // Usuarios normales solo pueden editar sus propias bitácoras.
  if (!req.user.can_view_all_logs && log.user_id !== req.user.id) {
    return res.status(403).json({ error: "No puedes editar esta bitácora" });
  }

  const { title, content } = req.body;
  db.prepare(`
    UPDATE logs SET title = COALESCE(?, title),
                    content = COALESCE(?, content),
                    updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(title ?? null, content ?? null, id);

  audit(req.user, "UPDATE_LOG", "log", id);
  res.json({ ok: true });
});

app.delete("/api/logs/:id", auth, requirePermission("can_manage_logs"), (req, res) => {
  const id = Number(req.params.id);
  const log = db.prepare("SELECT * FROM logs WHERE id = ?").get(id);
  if (!log) return res.status(404).json({ error: "Bitácora no encontrada" });

  if (!req.user.can_view_all_logs && log.user_id !== req.user.id) {
    return res.status(403).json({ error: "No puedes borrar esta bitácora" });
  }

  db.prepare("DELETE FROM logs WHERE id = ?").run(id);
  audit(req.user, "DELETE_LOG", "log", id);
  res.json({ ok: true });
});

// Búsqueda global
app.get("/api/search", auth, (req, res) => {
  const q = String(req.query.q || "").trim();
  if (!q) return res.json({ users: [], logs: [] });

  const like = `%${q}%`;
  const users = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.discord, r.name AS role_name
    FROM users u JOIN roles r ON r.id = u.role_id
    WHERE u.username LIKE ? OR u.display_name LIKE ? OR u.discord LIKE ?
    ORDER BY r.level DESC
    LIMIT 20
  `).all(like, like, like);

  const logs = req.user.can_view_all_logs
    ? db.prepare(`
        SELECT l.id, l.title, l.created_at, u.username, u.display_name
        FROM logs l JOIN users u ON u.id = l.user_id
        WHERE l.title LIKE ? OR l.content LIKE ?
        ORDER BY l.created_at DESC LIMIT 20
      `).all(like, like)
    : db.prepare(`
        SELECT l.id, l.title, l.created_at, u.username, u.display_name
        FROM logs l JOIN users u ON u.id = l.user_id
        WHERE l.user_id = ? AND (l.title LIKE ? OR l.content LIKE ?)
        ORDER BY l.created_at DESC LIMIT 20
      `).all(req.user.id, like, like);

  res.json({ users, logs });
});

app.get("/api/audit", auth, requirePermission("can_manage_users"), (req, res) => {
  res.json(db.prepare(`
    SELECT a.*, u.username AS actor_username
    FROM audit_log a
    LEFT JOIN users u ON u.id = a.actor_user_id
    ORDER BY a.created_at DESC
    LIMIT 100
  `).all());
});

app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/')) {
    return res.sendFile(path.join(__dirname, 'public', 'index.html'));
  }
  next();
});

app.listen(PORT, () => {
  console.log(`S2K Dashboard: http://localhost:${PORT}`);
});
