require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const MySQLStoreFactory = require('express-mysql-session');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const pool = require('./database');

const app = express();
const port = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';
const databaseOptions = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'afyatrack',
};
const MySQLStore = MySQLStoreFactory(session);
const sessionStore = new MySQLStore({ ...databaseOptions, createDatabaseTable: true, clearExpired: true, checkExpirationInterval: 15 * 60 * 1000 });
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('AfyaTrack dummy password used for timing only', 12);

if (isProduction && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32 || process.env.SESSION_SECRET.startsWith('replace-'))) {
  throw new Error('Set SESSION_SECRET to a random value with at least 32 characters in production.');
}

app.disable('x-powered-by');
if (isProduction) app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'templates'));
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'script-src': ["'self'", 'https://cdn.jsdelivr.net'],
      'style-src': ["'self'", 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
    },
  },
}));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(express.json({ limit: '20kb' }));
app.use('/static', express.static(path.join(__dirname, 'static'), { maxAge: isProduction ? '1d' : 0 }));
app.use(session({
  name: 'afyatrack.sid',
  secret: process.env.SESSION_SECRET || 'local-demo-only-change-this-session-secret',
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: isProduction, maxAge: 8 * 60 * 60 * 1000 },
}));

app.use((req, res, next) => {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const supplied = req.get('x-csrf-token') || req.body?._csrf || '';
    const expected = req.session.csrfToken;
    const a = Buffer.from(String(supplied));
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).send('Request expired. Reload the page and try again.');
    }
  }
  res.locals.csrfToken = req.session.csrfToken;
  res.locals.currentUser = req.session.user || null;
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  next();
});

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const roles = {
  admin: ['admin'],
  clinical: ['admin', 'nurse'],
  read: ['admin', 'nurse', 'analyst'],
};
const SERVICES = ['Outpatient', 'Antenatal care', 'Postnatal care', 'Child health', 'Follow-up', 'Immunization', 'Other'];

async function getActiveSessionUser(req) {
  if (!req.session.user) return null;
  const [rows] = await pool.execute('SELECT id, username, role, active FROM users WHERE id=? LIMIT 1', [req.session.user.id]);
  if (!rows.length || !rows[0].active) return null;
  req.session.user = { id: rows[0].id, username: rows[0].username, role: rows[0].role };
  return req.session.user;
}

const requireAuth = asyncRoute(async (req, res, next) => {
  const user = await getActiveSessionUser(req);
  if (!user) {
    if (req.session.user) req.session.destroy(() => {});
    return res.redirect('/login');
  }
  next();
});

function requireRole(...allowed) {
  return asyncRoute(async (req, res, next) => {
    const user = await getActiveSessionUser(req);
    if (!user) {
      if (req.session.user) req.session.destroy(() => {});
      return res.redirect('/login');
    }
    if (!allowed.includes(user.role)) return res.status(403).render('standalone-error', { title: 'Access denied', message: 'Your account does not have access to this page.' });
    next();
  });
}

function renderPage(res, page, title, locals = {}) {
  res.render(page, locals, (pageError, body) => {
    if (pageError) return res.status(500).render('standalone-error', { title: 'Page error', message: 'This page could not be displayed.' });
    res.render('layout', { title, body, current: locals.current || page, currentUser: res.locals.currentUser, csrfToken: res.locals.csrfToken, flash: res.locals.flash }, (layoutError, html) => {
      if (layoutError) return res.status(500).send('This page could not be displayed.');
      res.send(html);
    });
  });
}

function flash(req, type, message) {
  req.session.flash = { type, message };
}

function text(value, max, required = false) {
  const result = String(value ?? '').trim();
  if ((required && !result) || result.length > max) return null;
  return result || null;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function validDateTime(value) {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(String(value || ''));
  return Boolean(match && validDate(match[1]) && Number(match[2]) < 24 && Number(match[3]) < 60);
}

function dateInKenya(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function dateRange(query) {
  const today = dateInKenya();
  const first = new Date(`${today}T00:00:00+03:00`);
  first.setUTCDate(first.getUTCDate() - 29);
  const from = validDate(query.from) ? query.from : dateInKenya(first);
  const to = validDate(query.to) ? query.to : today;
  return from <= to ? { from, to } : { from: to, to: from };
}

function csvCell(value) {
  let cell = String(value ?? '');
  if (/^[\s\u0000-\u001f]*[=+@\-]/.test(cell)) cell = `'${cell}`;
  return `"${cell.replace(/"/g, '""')}"`;
}

async function audit(req, action, entity, entityId = null) {
  if (!req.session.user) return;
  await pool.execute('INSERT INTO audit_log (user_id, action, entity, entity_id) VALUES (?, ?, ?, ?)', [req.session.user.id, action, entity, entityId == null ? null : String(entityId)]);
}

app.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/dashboard');
  res.render('login');
});

app.post('/login', loginLimiter, asyncRoute(async (req, res) => {
  const username = text(req.body.username, 80, true);
  const password = String(req.body.password || '');
  if (!username || password.length > 200) {
    flash(req, 'error', 'Enter a valid username and password.');
    return res.redirect('/login');
  }
  const [users] = await pool.execute('SELECT id, username, password_hash, role, active FROM users WHERE username = ? LIMIT 1', [username]);
  const user = users[0];
  const matches = await bcrypt.compare(password, user ? user.password_hash : DUMMY_PASSWORD_HASH);
  if (!user || !user.active || !matches) {
    flash(req, 'error', 'The username or password was not recognized.');
    return res.redirect('/login');
  }
  await new Promise((resolve, reject) => req.session.regenerate((err) => err ? reject(err) : resolve()));
  req.session.user = { id: user.id, username: user.username, role: user.role };
  req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  await audit(req, 'sign_in', 'user', user.id);
  res.redirect('/dashboard');
}));

app.post('/logout', requireAuth, asyncRoute(async (req, res) => {
  await audit(req, 'sign_out', 'user', req.session.user.id);
  req.session.destroy(() => res.redirect('/login'));
}));

app.get('/', (req, res) => res.redirect(req.session.user ? '/dashboard' : '/login'));

app.get('/dashboard', requireAuth, asyncRoute(async (req, res) => {
  const [[patientCount]] = await pool.query('SELECT COUNT(*) AS count FROM patients');
  const [[appointmentCount]] = await pool.query('SELECT COUNT(*) AS count FROM appointments');
  const [[todayCount]] = await pool.query('SELECT COUNT(*) AS count FROM appointments WHERE DATE(scheduled_at) = CURDATE() AND status <> "Cancelled"');
  const [[mchCount]] = await pool.query('SELECT COUNT(*) AS count FROM maternal_child_records WHERE visit_date >= DATE_FORMAT(CURDATE(), "%Y-%m-01")');
  const [stock] = await pool.query('SELECT id, name, stock_quantity, unit, reorder_level FROM medicines WHERE stock_quantity <= reorder_level ORDER BY stock_quantity ASC LIMIT 5');
  const [[lowStockCount]] = await pool.query('SELECT COUNT(*) AS count FROM medicines WHERE stock_quantity <= reorder_level');
  const [attendance] = await pool.query('SELECT DATE_FORMAT(scheduled_at, "%a") AS label, DATE(scheduled_at) AS visit_day, COUNT(*) AS total FROM appointments WHERE scheduled_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY) AND status <> "Cancelled" GROUP BY DATE(scheduled_at), DATE_FORMAT(scheduled_at, "%a") ORDER BY visit_day');
  const [services] = await pool.query('SELECT service AS label, COUNT(*) AS total FROM appointments WHERE scheduled_at >= DATE_SUB(CURDATE(), INTERVAL 29 DAY) AND status <> "Cancelled" GROUP BY service ORDER BY total DESC LIMIT 5');
  const [[serviceTotal]] = await pool.query('SELECT COUNT(*) AS count FROM appointments WHERE scheduled_at >= DATE_SUB(CURDATE(), INTERVAL 29 DAY) AND status <> "Cancelled"');
  let upcoming = [];
  if (req.session.user.role !== 'analyst') {
    [upcoming] = await pool.execute('SELECT a.id, DATE_FORMAT(a.scheduled_at, "%H:%i") AS time, p.full_name, p.patient_number, a.service, a.status FROM appointments a JOIN patients p ON p.id=a.patient_id WHERE DATE(a.scheduled_at)=CURDATE() AND a.scheduled_at>=NOW() AND a.status IN ("Scheduled", "Checked in") ORDER BY a.scheduled_at LIMIT 8');
  }
  const today = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Africa/Nairobi' }).format(new Date());
  const data = {
    patients: patientCount.count, appointments: appointmentCount.count, attendance: todayCount.count,
    maternal_visits: mchCount.count, low_stock: lowStockCount.count,
    low_stock_items: stock.map((m) => ({ name: m.name, remaining: `${m.stock_quantity} ${m.unit}`, level: Number(m.stock_quantity) === 0 ? 'Critical' : 'Low' })),
    appointments_today: upcoming,
    attendance_labels: attendance.map((d) => d.label), attendance_values: attendance.map((d) => Number(d.total)),
    service_labels: services.map((d) => d.label), service_values: services.map((d) => Math.round(Number(d.total) / Math.max(Number(serviceTotal.count), 1) * 100)),
    service_total: serviceTotal.count,
  };
  renderPage(res, 'index', 'Facility overview · AfyaTrack', { data, today, role: req.session.user.role, current: 'dashboard' });
}));

app.get('/api/dashboard', requireAuth, asyncRoute(async (req, res) => {
  const [[patients]] = await pool.query('SELECT COUNT(*) AS total FROM patients');
  const [[appointments]] = await pool.query('SELECT COUNT(*) AS total FROM appointments');
  const [[today]] = await pool.query('SELECT COUNT(*) AS total FROM appointments WHERE DATE(scheduled_at)=CURDATE()');
  res.json({ patients: patients.total, appointments: appointments.total, attendanceToday: today.total });
}));

app.get('/patients', requireRole(...roles.clinical), asyncRoute(async (req, res) => {
  const search = text(req.query.q, 100) || '';
  const like = `%${search}%`;
  const [patients] = await pool.execute('SELECT id, patient_number, full_name, date_of_birth, sex, phone, subcounty, village, created_at FROM patients WHERE (? = "" OR full_name LIKE ? OR patient_number LIKE ? OR phone LIKE ?) ORDER BY created_at DESC LIMIT 200', [search, like, like, like]);
  renderPage(res, 'patients', 'Patients · AfyaTrack', { patients, search, current: 'patients' });
}));

app.post('/patients', requireRole(...roles.clinical), asyncRoute(async (req, res) => {
  const fullName = text(req.body.full_name, 160, true);
  const dob = req.body.date_of_birth ? req.body.date_of_birth : null;
  const sex = ['Female', 'Male', 'Other', 'Not recorded'].includes(req.body.sex) ? req.body.sex : 'Not recorded';
  const phone = text(req.body.phone, 30);
  const subcounty = text(req.body.subcounty, 100);
  const village = text(req.body.village, 120);
  if (!fullName || (dob && !validDate(dob))) {
    flash(req, 'error', 'Enter a patient name and a valid date of birth.');
    return res.redirect('/patients');
  }
  const patientNumber = `AF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const [result] = await pool.execute('INSERT INTO patients (patient_number, full_name, date_of_birth, sex, phone, subcounty, village, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [patientNumber, fullName, dob, sex, phone, subcounty, village, req.session.user.id]);
  await audit(req, 'create', 'patient', result.insertId);
  flash(req, 'success', `Patient registered with ID ${patientNumber}.`);
  res.redirect('/patients');
}));

app.get('/patients/:id', requireRole(...roles.clinical), asyncRoute(async (req, res) => {
  const [[patient]] = await pool.execute('SELECT id, patient_number, full_name, date_of_birth, sex, phone, subcounty, village, created_at FROM patients WHERE id = ?', [req.params.id]);
  if (!patient) return res.status(404).render('error', { title: 'Patient not found', message: 'This patient record does not exist.' });
  const [appointments] = await pool.execute('SELECT id, DATE_FORMAT(scheduled_at, "%Y-%m-%d %H:%i") AS scheduled_at, service, status FROM appointments WHERE patient_id = ? ORDER BY scheduled_at DESC LIMIT 25', [patient.id]);
  const [careRecords] = await pool.execute('SELECT record_type, visit_date, gestational_weeks, vaccine, notes FROM maternal_child_records WHERE patient_id = ? ORDER BY visit_date DESC LIMIT 25', [patient.id]);
  await audit(req, 'view', 'patient', patient.id);
  renderPage(res, 'patient-detail', 'Patient record · AfyaTrack', { patient, appointments, careRecords, current: 'patients' });
}));

app.post('/patients/:id/update', requireRole(...roles.clinical), asyncRoute(async (req, res) => {
  const fullName = text(req.body.full_name, 160, true);
  const dob = req.body.date_of_birth || null;
  const sex = ['Female', 'Male', 'Other', 'Not recorded'].includes(req.body.sex) ? req.body.sex : 'Not recorded';
  if (!fullName || (dob && !validDate(dob))) {
    flash(req, 'error', 'Check the name and date of birth.');
    return res.redirect(`/patients/${req.params.id}`);
  }
  await pool.execute('UPDATE patients SET full_name=?, date_of_birth=?, sex=?, phone=?, subcounty=?, village=? WHERE id=?', [fullName, dob, sex, text(req.body.phone, 30), text(req.body.subcounty, 100), text(req.body.village, 120), req.params.id]);
  await audit(req, 'update', 'patient', req.params.id);
  flash(req, 'success', 'Patient record updated.');
  res.redirect(`/patients/${req.params.id}`);
}));

app.get('/appointments', requireRole(...roles.clinical), asyncRoute(async (req, res) => {
  const [appointments] = await pool.query('SELECT a.id, DATE_FORMAT(a.scheduled_at, "%Y-%m-%dT%H:%i") AS scheduled_at, a.service, a.status, p.full_name, p.patient_number FROM appointments a JOIN patients p ON p.id=a.patient_id ORDER BY a.scheduled_at DESC LIMIT 250');
  const [patients] = await pool.query('SELECT id, patient_number, full_name FROM patients ORDER BY full_name LIMIT 1000');
  renderPage(res, 'appointments', 'Appointments · AfyaTrack', { appointments, patients, services: SERVICES, current: 'appointments' });
}));

app.post('/appointments', requireRole(...roles.clinical), asyncRoute(async (req, res) => {
  const patientId = Number(req.body.patient_id);
  const scheduledAt = String(req.body.scheduled_at || '');
  const service = text(req.body.service, 100, true);
  if (!Number.isSafeInteger(patientId) || !validDateTime(scheduledAt) || !SERVICES.includes(service)) {
    flash(req, 'error', 'Choose a patient, date/time, and service.');
    return res.redirect('/appointments');
  }
  const [result] = await pool.execute('INSERT INTO appointments (patient_id, scheduled_at, service, created_by) VALUES (?, ?, ?, ?)', [patientId, scheduledAt.replace('T', ' '), service, req.session.user.id]);
  await audit(req, 'create', 'appointment', result.insertId);
  flash(req, 'success', 'Appointment scheduled.');
  res.redirect('/appointments');
}));

app.post('/appointments/:id/status', requireRole(...roles.clinical), asyncRoute(async (req, res) => {
  const allowed = ['Scheduled', 'Checked in', 'Completed', 'Cancelled', 'No show'];
  if (!allowed.includes(req.body.status)) return res.status(400).send('Invalid appointment status.');
  await pool.execute('UPDATE appointments SET status=? WHERE id=?', [req.body.status, req.params.id]);
  await audit(req, 'update_status', 'appointment', req.params.id);
  flash(req, 'success', 'Appointment status updated.');
  res.redirect('/appointments');
}));

app.post('/appointments/:id/update', requireRole(...roles.clinical), asyncRoute(async (req, res) => {
  const scheduledAt = String(req.body.scheduled_at || '');
  const service = text(req.body.service, 100, true);
  if (!validDateTime(scheduledAt) || !SERVICES.includes(service)) {
    flash(req, 'error', 'Enter a valid appointment date, time, and service.');
    return res.redirect('/appointments');
  }
  await pool.execute('UPDATE appointments SET scheduled_at=?, service=? WHERE id=?', [scheduledAt.replace('T', ' '), service, req.params.id]);
  await audit(req, 'reschedule', 'appointment', req.params.id);
  flash(req, 'success', 'Appointment date and service updated.');
  res.redirect('/appointments');
}));

app.get('/maternal-child', requireRole(...roles.clinical), asyncRoute(async (req, res) => {
  const [records] = await pool.query('SELECT r.id, r.record_type, r.visit_date, r.gestational_weeks, r.vaccine, r.notes, p.full_name, p.patient_number FROM maternal_child_records r JOIN patients p ON p.id=r.patient_id ORDER BY r.visit_date DESC LIMIT 250');
  const [patients] = await pool.query('SELECT id, patient_number, full_name FROM patients ORDER BY full_name LIMIT 1000');
  renderPage(res, 'maternal-child', 'Maternal & child health · AfyaTrack', { records, patients, current: 'maternal-child' });
}));

app.post('/maternal-child', requireRole(...roles.clinical), asyncRoute(async (req, res) => {
  const patientId = Number(req.body.patient_id);
  const visitDate = req.body.visit_date;
  const type = req.body.record_type;
  const weeks = req.body.gestational_weeks ? Number(req.body.gestational_weeks) : null;
  const vaccine = text(req.body.vaccine, 120);
  if (!Number.isSafeInteger(patientId) || !validDate(visitDate) || !['Antenatal', 'Postnatal', 'Immunization'].includes(type) || (weeks !== null && (!Number.isInteger(weeks) || weeks < 1 || weeks > 45)) || (type === 'Immunization' && !vaccine)) {
    flash(req, 'error', 'Check the patient, record type, date, and gestational weeks.');
    return res.redirect('/maternal-child');
  }
  const [result] = await pool.execute('INSERT INTO maternal_child_records (patient_id, record_type, visit_date, gestational_weeks, vaccine, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)', [patientId, type, visitDate, weeks, vaccine, text(req.body.notes, 1000), req.session.user.id]);
  await audit(req, 'create', 'maternal_child_record', result.insertId);
  flash(req, 'success', 'Maternal or child health record saved.');
  res.redirect('/maternal-child');
}));

app.get('/surveillance', requireRole(...roles.read), asyncRoute(async (req, res) => {
  let cases;
  if (req.session.user.role === 'analyst') {
    [cases] = await pool.query('SELECT DATE_FORMAT(reported_on, "%Y-%m") AS report_month, disease_name, SUM(case_count) AS case_count FROM disease_cases GROUP BY report_month, disease_name ORDER BY report_month DESC, disease_name LIMIT 300');
  } else {
    [cases] = await pool.query('SELECT id, disease_name, reported_on, subcounty, case_count, notes FROM disease_cases ORDER BY reported_on DESC LIMIT 300');
  }
  renderPage(res, 'surveillance', 'Disease surveillance · AfyaTrack', { cases, isAnalyst: req.session.user.role === 'analyst', current: 'surveillance' });
}));

app.post('/surveillance', requireRole(...roles.clinical), asyncRoute(async (req, res) => {
  const disease = text(req.body.disease_name, 120, true);
  const reportedOn = req.body.reported_on;
  const count = Number(req.body.case_count || 1);
  if (!disease || !validDate(reportedOn) || !Number.isSafeInteger(count) || count < 1 || count > 10000) {
    flash(req, 'error', 'Enter a disease, valid report date, and case count from 1 to 10,000.');
    return res.redirect('/surveillance');
  }
  const [result] = await pool.execute('INSERT INTO disease_cases (disease_name, reported_on, subcounty, case_count, notes, created_by) VALUES (?, ?, ?, ?, ?, ?)', [disease, reportedOn, text(req.body.subcounty, 100), count, text(req.body.notes, 500), req.session.user.id]);
  await audit(req, 'create', 'disease_report', result.insertId);
  flash(req, 'success', 'Disease report recorded.');
  res.redirect('/surveillance');
}));

app.get('/inventory', requireRole(...roles.read), asyncRoute(async (req, res) => {
  const [medicines] = await pool.query('SELECT id, name, form, unit, stock_quantity, reorder_level, updated_at FROM medicines ORDER BY (stock_quantity <= reorder_level) DESC, name');
  const [movements] = await pool.query('SELECT s.created_at, m.name AS medicine, m.unit, s.quantity_change, s.reason, u.username FROM stock_movements s JOIN medicines m ON m.id=s.medicine_id LEFT JOIN users u ON u.id=s.changed_by ORDER BY s.created_at DESC LIMIT 100');
  renderPage(res, 'inventory', 'Medicine inventory · AfyaTrack', { medicines, movements, canEdit: ['admin', 'nurse'].includes(req.session.user.role), current: 'inventory' });
}));

app.post('/inventory', requireRole(...roles.clinical), asyncRoute(async (req, res) => {
  const name = text(req.body.name, 160, true);
  const form = text(req.body.form, 80, true);
  const unit = text(req.body.unit, 40, true);
  const stock = Number(req.body.stock_quantity);
  const reorder = Number(req.body.reorder_level);
  if (!name || !form || !unit || !Number.isSafeInteger(stock) || stock < 0 || !Number.isSafeInteger(reorder) || reorder < 0) {
    flash(req, 'error', 'Enter a medicine, form, unit, and valid stock values.');
    return res.redirect('/inventory');
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute('INSERT INTO medicines (name, form, unit, stock_quantity, reorder_level) VALUES (?, ?, ?, ?, ?)', [name, form, unit, stock, reorder]);
    if (stock > 0) await connection.execute('INSERT INTO stock_movements (medicine_id, quantity_change, reason, changed_by) VALUES (?, ?, ?, ?)', [result.insertId, stock, 'Opening balance', req.session.user.id]);
    await connection.commit();
    await audit(req, 'create', 'medicine', result.insertId);
    flash(req, 'success', 'Medicine added to inventory.');
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') flash(req, 'error', 'That medicine is already in inventory.');
    else throw error;
  } finally { connection.release(); }
  res.redirect('/inventory');
}));

app.post('/inventory/:id/stock', requireRole(...roles.clinical), asyncRoute(async (req, res) => {
  const change = Number(req.body.quantity_change);
  const reason = text(req.body.reason, 200, true);
  if (!Number.isSafeInteger(change) || change === 0 || Math.abs(change) > 100000 || !reason) {
    flash(req, 'error', 'Enter a stock change and reason.');
    return res.redirect('/inventory');
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute('SELECT stock_quantity FROM medicines WHERE id=? FOR UPDATE', [req.params.id]);
    if (!rows.length || Number(rows[0].stock_quantity) + change < 0) {
      await connection.rollback();
      flash(req, 'error', rows.length ? 'Stock cannot go below zero.' : 'Medicine not found.');
      return res.redirect('/inventory');
    }
    await connection.execute('UPDATE medicines SET stock_quantity=stock_quantity+? WHERE id=?', [change, req.params.id]);
    await connection.execute('INSERT INTO stock_movements (medicine_id, quantity_change, reason, changed_by) VALUES (?, ?, ?, ?)', [req.params.id, change, reason, req.session.user.id]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  await audit(req, 'stock_change', 'medicine', req.params.id);
  flash(req, 'success', 'Stock movement recorded.');
  res.redirect('/inventory');
}));

app.get('/analytics', requireRole(...roles.read), asyncRoute(async (req, res) => {
  const range = dateRange(req.query);
  const [attendance] = await pool.execute('SELECT DATE(scheduled_at) AS day, COUNT(*) AS visits FROM appointments WHERE DATE(scheduled_at) BETWEEN ? AND ? AND status <> "Cancelled" GROUP BY DATE(scheduled_at) ORDER BY day', [range.from, range.to]);
  const [diseases] = await pool.execute('SELECT disease_name, SUM(case_count) AS cases FROM disease_cases WHERE reported_on BETWEEN ? AND ? GROUP BY disease_name ORDER BY cases DESC', [range.from, range.to]);
  const [services] = await pool.execute('SELECT service, COUNT(*) AS visits FROM appointments WHERE DATE(scheduled_at) BETWEEN ? AND ? AND status <> "Cancelled" GROUP BY service ORDER BY visits DESC', [range.from, range.to]);
  renderPage(res, 'analytics', 'Reports & analytics · AfyaTrack', { ...range, attendance, diseases, services, current: 'analytics' });
}));

app.get('/analytics/export.csv', requireRole(...roles.read), asyncRoute(async (req, res) => {
  const range = dateRange(req.query);
  const [rows] = await pool.execute('SELECT DATE(scheduled_at) AS visit_day, service, status, COUNT(*) AS appointment_count FROM appointments WHERE DATE(scheduled_at) BETWEEN ? AND ? GROUP BY DATE(scheduled_at), service, status ORDER BY visit_day, service, status LIMIT 20000', [range.from, range.to]);
  const [diseaseRows] = await pool.execute('SELECT reported_on, disease_name, SUM(case_count) AS cases FROM disease_cases WHERE reported_on BETWEEN ? AND ? GROUP BY reported_on, disease_name ORDER BY reported_on, disease_name LIMIT 20000', [range.from, range.to]);
  const reportRows = [
    ...rows.map((r) => ['Appointments', r.visit_day, r.service, r.status, r.appointment_count]),
    ...diseaseRows.map((r) => ['Disease cases', r.reported_on, r.disease_name, '', r.cases]),
  ];
  const csv = [['record_type', 'date', 'category', 'status', 'count'], ...reportRows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="afyatrack-appointments-${range.from}-to-${range.to}.csv"`);
  res.send(`\uFEFF${csv}`);
}));

app.get('/users', requireRole(...roles.admin), asyncRoute(async (req, res) => {
  const [users] = await pool.query('SELECT id, username, role, active, created_at FROM users ORDER BY created_at');
  renderPage(res, 'users', 'User accounts · AfyaTrack', { users, current: 'users' });
}));

app.post('/users', requireRole(...roles.admin), asyncRoute(async (req, res) => {
  const username = text(req.body.username, 80, true);
  const password = String(req.body.password || '');
  const role = req.body.role;
  if (!username || !/^[a-zA-Z0-9._-]{3,80}$/.test(username) || password.length < 12 || password.length > 200 || !['admin', 'nurse', 'analyst'].includes(role)) {
    flash(req, 'error', 'Use a username of 3–80 letters/numbers or ._-; password must be at least 12 characters; choose a valid role.');
    return res.redirect('/users');
  }
  const hash = await bcrypt.hash(password, 12);
  try {
    const [result] = await pool.execute('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)', [username, hash, role]);
    await audit(req, 'create', 'user', result.insertId);
    flash(req, 'success', 'User account created. Share its credentials securely.');
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') flash(req, 'error', 'That username already exists.');
    else throw error;
  }
  res.redirect('/users');
}));

app.post('/users/:id/active', requireRole(...roles.admin), asyncRoute(async (req, res) => {
  const active = req.body.active === 'true' ? 1 : 0;
  if (String(req.params.id) === String(req.session.user.id) && !active) {
    flash(req, 'error', 'You cannot deactivate your own signed-in account.');
    return res.redirect('/users');
  }
  await pool.execute('UPDATE users SET active=? WHERE id=?', [active, req.params.id]);
  await audit(req, active ? 'activate' : 'deactivate', 'user', req.params.id);
  flash(req, 'success', 'User account updated.');
  res.redirect('/users');
}));

app.use((req, res) => res.status(404).render('standalone-error', { title: 'Page not found', message: 'The page you requested could not be found.' }));
app.use((error, req, res, next) => {
  console.error(`Request failed: ${error.code || error.name || 'unknown error'}`);
  if (res.headersSent) return next(error);
  res.status(500).render('standalone-error', { title: 'Something went wrong', message: 'The request could not be completed. Try again or contact the system administrator.' });
});

async function start() {
  await pool.query('SELECT 1');
  app.listen(port, () => console.log(`AfyaTrack is running at http://localhost:${port}`));
}

if (require.main === module) {
  start().catch((error) => {
    console.error(`AfyaTrack could not connect to MySQL. Check your DB_* settings and run npm run db:setup. ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = app;
