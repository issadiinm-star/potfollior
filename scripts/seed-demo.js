require('dotenv').config();
const pool = require('../database');

const shiftDate = (days) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((part) => [part.type, part.value]));
  const date = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + days));
  return date.toISOString().slice(0, 10);
};

async function main() {
  const [[admin]] = await pool.query("SELECT id FROM users WHERE role='admin' AND active=1 ORDER BY id LIMIT 1");
  if (!admin) throw new Error('Create an administrator first with npm run create-admin.');

  const demoPatients = [
    ['DEMO-0001', 'Demo Patient Amina', '1994-04-12', 'Female', 'Garissa Township', 'Demo Village A'],
    ['DEMO-0002', 'Demo Patient Hassan', '1988-09-03', 'Male', 'Balambala', 'Demo Village B'],
    ['DEMO-0003', 'Demo Patient Fatuma', '2001-01-25', 'Female', 'Dadaab', 'Demo Village C'],
    ['DEMO-0004', 'Demo Patient Mohamed', '2019-06-08', 'Male', 'Fafi', 'Demo Village D'],
    ['DEMO-0005', 'Demo Patient Halima', '1977-11-16', 'Female', 'Ijara', 'Demo Village E'],
  ];
  for (const [number, name, dob, sex, subcounty, village] of demoPatients) {
    await pool.execute('INSERT IGNORE INTO patients (patient_number, full_name, date_of_birth, sex, subcounty, village, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)', [number, name, dob, sex, subcounty, village, admin.id]);
  }
  const [patients] = await pool.query("SELECT id, patient_number FROM patients WHERE patient_number LIKE 'DEMO-%' ORDER BY patient_number");
  const patientIds = Object.fromEntries(patients.map((p) => [p.patient_number, p.id]));
  const appointmentSamples = [
    [shiftDate(-2), 'Outpatient', 'Completed'], [shiftDate(-1), 'Antenatal care', 'Completed'],
    [shiftDate(0), 'Child health', 'Scheduled'], [shiftDate(1), 'Follow-up', 'Scheduled'],
    [shiftDate(3), 'Outpatient', 'Scheduled'], [shiftDate(-4), 'Maternal care', 'Completed'],
  ];
  for (const [i, [day, service, status]] of appointmentSamples.entries()) {
    const patientNumber = `DEMO-000${(i % 5) + 1}`;
    const dateTime = `${day} ${i % 2 ? '10:30:00' : '09:00:00'}`;
    const [[exists]] = await pool.execute('SELECT id FROM appointments WHERE patient_id=? AND scheduled_at=? AND service=? LIMIT 1', [patientIds[patientNumber], dateTime, service]);
    if (!exists) await pool.execute('INSERT INTO appointments (patient_id, scheduled_at, service, status, created_by) VALUES (?, ?, ?, ?, ?)', [patientIds[patientNumber], dateTime, service, status, admin.id]);
  }

  const careSamples = [
    [patientIds['DEMO-0001'], 'Antenatal', shiftDate(-8), 24, null, 'Fictional sample visit'],
    [patientIds['DEMO-0003'], 'Immunization', shiftDate(-2), null, 'Measles-Rubella · Demo', 'Fictional sample record'],
    [patientIds['DEMO-0005'], 'Postnatal', shiftDate(-1), null, null, 'Fictional sample visit'],
  ];
  for (const row of careSamples) {
    const [[exists]] = await pool.execute('SELECT id FROM maternal_child_records WHERE patient_id=? AND visit_date=? AND record_type=? LIMIT 1', [row[0], row[2], row[1]]);
    if (!exists) await pool.execute('INSERT INTO maternal_child_records (patient_id, record_type, visit_date, gestational_weeks, vaccine, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)', [...row, admin.id]);
  }

  const diseaseSamples = [['Malaria', shiftDate(-1), 'Garissa Township', 4], ['Acute watery diarrhoea', shiftDate(-5), 'Dadaab', 2], ['Malaria', shiftDate(-10), 'Balambala', 3]];
  for (const row of diseaseSamples) {
    const [[exists]] = await pool.execute('SELECT id FROM disease_cases WHERE disease_name=? AND reported_on=? AND subcounty=? AND notes=? LIMIT 1', [...row.slice(0, 3), 'Fictional demonstration data']);
    if (!exists) await pool.execute('INSERT INTO disease_cases (disease_name, reported_on, subcounty, case_count, notes, created_by) VALUES (?, ?, ?, ?, ?, ?)', [...row, 'Fictional demonstration data', admin.id]);
  }

  const medicines = [
    ['Oral rehydration salts · Demo', 'Sachet', 'sachets', 18, 25],
    ['Paracetamol 500 mg · Demo', 'Tablet', 'tablets', 240, 100],
    ['Amoxicillin 250 mg · Demo', 'Capsule', 'capsules', 12, 30],
  ];
  for (const row of medicines) await pool.execute('INSERT IGNORE INTO medicines (name, form, unit, stock_quantity, reorder_level) VALUES (?, ?, ?, ?, ?)', row);
  console.log('Fictional AfyaTrack demonstration records are ready.');
}

main().catch((error) => { console.error(`Demo data setup failed: ${error.message}`); process.exitCode = 1; }).finally(() => pool.end());
