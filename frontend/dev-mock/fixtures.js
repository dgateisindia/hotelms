const hotel = {
  hotelId: 901,
  displayId: "HT-0901",
  name: "Cedar Court Hotel",
  city: "Bengaluru",
  state: "Karnataka",
  type: "Business Hotel",
  status: "active",
  rooms: { total: 24, occupied: 14, available: 8, maintenance: 1, cleaning: 1 },
  admins: { count: 1 },
  today: { arrivals: 3, departures: 2, bookings: 5, revenue: 24500 },
  pendingRequests: 2,
};

const accounts = {
  super_admin: { role: "super_admin", fullName: "Preview Super Admin", email: "owner@example.test" },
  admin: { role: "admin", adminId: 910, fullName: "Preview Hotel Admin", email: "admin@example.test" },
};

const staff = [
  { id: 920, staffId: "STF-0920", name: "Meera Iyer", dept: "Front Office", designation: "Receptionist", phone: "9000000901", email: "meera@example.test", salary: 32000, joinDate: "2025-08-04", emergencyContact: "9000000999", status: "Active" },
  { id: 921, staffId: "STF-0921", name: "Arun Rao", dept: "Housekeeping", designation: "Housekeeping Supervisor", phone: "9000000902", email: "arun@example.test", salary: 30000, joinDate: "2025-10-14", emergencyContact: "9000000999", status: "Active" },
];

function dashboard(date) {
  return {
    selectedDate: date,
    bookingsForDate: 5,
    arrivalsForDate: 3,
    departuresForDate: 2,
    occupiedRooms: hotel.rooms.occupied,
    availableRooms: hotel.rooms.available,
    revenueForDate: 24500,
    roomStatus: { ...hotel.rooms },
    todayArrivals: [],
    todayDepartures: [],
    latestBookings: [],
  };
}

module.exports = { accounts, dashboard, hotel, staff };
