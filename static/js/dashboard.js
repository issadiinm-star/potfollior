const readJson = (id) => {
  const element = document.getElementById(id);
  if (!element) return null;
  try { return JSON.parse(element.textContent); } catch { return null; }
};

const dashboard = readJson('dashboard-data');
const attendanceCanvas = document.getElementById('attendanceChart');
if (attendanceCanvas && window.Chart && dashboard) {
  new Chart(attendanceCanvas, {
    type: 'line',
    data: {
      labels: dashboard.attendance_labels,
      datasets: [{
        data: dashboard.attendance_values,
        borderColor: '#238b60', backgroundColor: 'rgba(35,139,96,.09)',
        fill: true, tension: .38, borderWidth: 2, pointRadius: 3,
        pointHoverRadius: 5, pointBackgroundColor: '#fff', pointBorderWidth: 2,
        pointBorderColor: '#238b60'
      }]
    },
    options: {
      maintainAspectRatio: false, responsive: true,
      plugins: { legend: { display: false }, tooltip: { displayColors: false, backgroundColor: '#20382c', padding: 10, callbacks: { label: item => `${item.raw} appointments` } } },
      scales: {
        x: { grid: { display: false }, border: { display: false }, ticks: { color: '#9aa59f', font: { family: 'DM Sans', size: 9 } } },
        y: { beginAtZero: true, ticks: { precision: 0, color: '#a5aea9', font: { family: 'DM Sans', size: 9 }, padding: 8 }, grid: { color: '#f0f3f1', drawTicks: false }, border: { display: false } }
      }
    }
  });
}

const servicesCanvas = document.getElementById('servicesChart');
if (servicesCanvas && window.Chart && dashboard) {
  new Chart(servicesCanvas, {
    type: 'doughnut',
    data: { labels: dashboard.service_labels, datasets: [{ data: dashboard.service_values, backgroundColor: ['#238c60', '#78bba0', '#e4be6d', '#d8dfdb', '#7694cf'], borderWidth: 0, hoverOffset: 4 }] },
    options: { maintainAspectRatio: false, responsive: true, cutout: '76%', plugins: { legend: { display: false }, tooltip: { callbacks: { label: item => `${item.label}: ${item.raw}%` } } } }
  });
}

const reportData = readJson('report-data');
const reportCanvas = document.getElementById('reportAttendanceChart');
if (reportCanvas && window.Chart && reportData) {
  new Chart(reportCanvas, {
    type: 'bar',
    data: { labels: reportData.attendance.map((row) => row.day), datasets: [{ label: 'Appointments', data: reportData.attendance.map((row) => Number(row.visits)), backgroundColor: '#77bd9d', borderRadius: 4 }] },
    options: { maintainAspectRatio: false, responsive: true, plugins: { legend: { display: false } }, scales: { x: { grid: { display: false }, border: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#f0f3f1' }, border: { display: false } } } }
  });
}

const menuButton = document.getElementById('menuButton');
const sidebar = document.getElementById('sidebar');
if (menuButton && sidebar) {
  menuButton.addEventListener('click', () => sidebar.classList.toggle('open'));
  document.addEventListener('click', (event) => {
    if (window.innerWidth <= 820 && sidebar.classList.contains('open') && !sidebar.contains(event.target) && !menuButton.contains(event.target)) sidebar.classList.remove('open');
  });
}
