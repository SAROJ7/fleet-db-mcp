// Creates a sample fleet database. Usage: npm run seed [-- /path/to/out.db]
import { DatabaseSync } from "node:sqlite";
import { rmSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

export function seed(path: string) {
  mkdirSync(dirname(path), { recursive: true });
  rmSync(path, { force: true });
  const db = new DatabaseSync(path);

  db.exec(`
    CREATE TABLE drivers (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      license_number TEXT NOT NULL UNIQUE,
      phone TEXT,
      hired_on TEXT NOT NULL
    );
    CREATE TABLE vehicles (
      id INTEGER PRIMARY KEY,
      plate TEXT NOT NULL UNIQUE,
      make TEXT NOT NULL,
      model TEXT NOT NULL,
      year INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('active','maintenance','retired')),
      odometer_km INTEGER NOT NULL,
      driver_id INTEGER REFERENCES drivers(id),
      next_service_due TEXT
    );
    CREATE TABLE service_records (
      id INTEGER PRIMARY KEY,
      vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
      service_date TEXT NOT NULL,
      type TEXT NOT NULL,
      cost REAL NOT NULL,
      odometer_km INTEGER NOT NULL,
      notes TEXT
    );
    CREATE INDEX idx_service_vehicle ON service_records(vehicle_id);
  `);

  const day = (offset: number) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);

  const drivers = [
    ["Aarav Sharma", "DL-1001", "555-0101", day(-1400)],
    ["Maya Lopez", "DL-1002", "555-0102", day(-900)],
    ["Kenji Watanabe", "DL-1003", "555-0103", day(-600)],
    ["Fatima Okafor", "DL-1004", "555-0104", day(-300)],
    ["Liam O'Brien", "DL-1005", null, day(-120)],
  ];
  const insD = db.prepare("INSERT INTO drivers (name, license_number, phone, hired_on) VALUES (?, ?, ?, ?)");
  for (const d of drivers) insD.run(...d);

  // plate, make, model, year, status, odometer, driver_id, next service (days from today)
  const vehicles: [string, string, string, number, string, number, number | null, number | null][] = [
    ["KA-01-AB-1234", "Toyota", "Hilux", 2021, "active", 84200, 1, -5],
    ["KA-02-CD-5678", "Ford", "Transit", 2019, "active", 152300, 2, 12],
    ["KA-03-EF-9012", "Tata", "Ace", 2022, "maintenance", 41000, null, 0],
    ["KA-04-GH-3456", "Mahindra", "Bolero", 2020, "active", 99800, 3, 45],
    ["KA-05-IJ-7890", "Toyota", "Innova", 2023, "active", 22100, 4, 25],
    ["KA-06-KL-2345", "Ashok Leyland", "Dost", 2016, "retired", 310500, null, -200],
    ["KA-07-MN-6789", "Hyundai", "H-100", 2022, "active", 37600, 5, 90],
    ["KA-08-OP-1357", "Ford", "Ranger", 2018, "active", 176400, null, -20],
  ];
  const insV = db.prepare(
    "INSERT INTO vehicles (plate, make, model, year, status, odometer_km, driver_id, next_service_due) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  );
  for (const [p, mk, md, y, s, o, d, n] of vehicles) insV.run(p, mk, md, y, s, o, d, n === null ? null : day(n));

  const types = ["oil change", "tire rotation", "brake service", "inspection", "battery replacement"];
  const costs: Record<string, number> = { "oil change": 80, "tire rotation": 45, "brake service": 320, inspection: 60, "battery replacement": 180 };
  const insS = db.prepare(
    "INSERT INTO service_records (vehicle_id, service_date, type, cost, odometer_km, notes) VALUES (?, ?, ?, ?, ?, ?)"
  );
  let n = 0;
  vehicles.forEach(([, , , , , odo], i) => {
    for (let k = 0; k < 5; k++) {
      const type = types[(i + k) % types.length];
      const cost = Math.round(costs[type] * (0.9 + ((i * 7 + k * 3) % 5) / 10) * 100) / 100;
      insS.run(i + 1, day(-30 - k * 75 - i * 3), type, cost, odo - k * 6000, k === 0 ? "most recent" : null);
      n++;
    }
  });

  db.close();
  return { drivers: drivers.length, vehicles: vehicles.length, service_records: n };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2] ?? fileURLToPath(new URL("../data/fleet.db", import.meta.url));
  console.log(`Seeded ${out}:`, seed(out));
}
