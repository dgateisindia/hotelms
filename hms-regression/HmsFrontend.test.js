import React from "react";
import { createRoot } from "react-dom/client";
import { act as legacyAct } from "react-dom/test-utils";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import BookingDesk from "./features/booking-desk/BookingDesk";
import CustomerRequests from "./features/customer-requests/CustomerRequests";
import * as bookingApi from "./features/booking-desk/api/bookingDeskApi";
import apiClient from "./shared/api/apiClient";

const act = React.act || legacyAct;
const mockSteps = {};
const room = {
  room_id: 201, room_number: "201", room_type: "Deluxe Room",
  capacity: 2, price_per_night: 1500
};

jest.mock("./shared/api/apiClient", () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() },
  getApiErrorMessage: (error, fallback) => error?.message || fallback
}));

jest.mock("./services/hotelSettingsService", () => ({
  __esModule: true,
  HOTEL_SETTINGS_SCOPE: { ADMIN: "admin" },
  default: { getSettings: jest.fn(async () => ({ settings: {} })) }
}));

jest.mock("./features/booking-desk/api/bookingDeskApi", () => ({
  addReservationGroupRooms: jest.fn(), createBooking: jest.fn(),
  getAvailableRooms: jest.fn(), getBooking: jest.fn(), getReservationGroup: jest.fn(),
  lookupCustomer: jest.fn(), quoteBooking: jest.fn(), quoteBookingEdit: jest.fn(),
  quoteReservationGroupRooms: jest.fn(), saveBookingEdit: jest.fn(), updateCustomer: jest.fn()
}));

jest.mock("./features/booking-desk/components/GuestStep", () => props => {
  mockSteps.guest = props;
  return null;
});
jest.mock("./features/booking-desk/components/StayRoomsStep", () => props => {
  mockSteps.stay = props;
  return null;
});
jest.mock("./features/booking-desk/components/ReservationPaymentStep", () => props => {
  mockSteps.payment = props;
  return null;
});
jest.mock("./features/booking-desk/components/ReviewStep", () => props => {
  mockSteps.review = props;
  return null;
});
jest.mock("./features/booking-desk/components/BookingDeskFooter", () => {
  const React = require("react");
  const Footer = jest.requireActual("./features/booking-desk/components/BookingDeskFooter").default;
  return props => {
    mockSteps.footer = props;
    return React.createElement(Footer, props);
  };
});

let container;
let root;
let previousAct;
let previousScroll;
let previousCrypto;

beforeEach(() => {
  jest.resetAllMocks();
  jest.useFakeTimers();
  for (const key of Object.keys(mockSteps)) delete mockSteps[key];
  previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT;
  previousScroll = HTMLElement.prototype.scrollIntoView;
  previousCrypto = Object.getOwnPropertyDescriptor(window, "crypto");
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  HTMLElement.prototype.scrollIntoView = jest.fn();
  Object.defineProperty(window, "crypto", {
    configurable: true, value: require("node:crypto").webcrypto
  });

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  HTMLElement.prototype.scrollIntoView = previousScroll;
  globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct;
  if (previousCrypto) Object.defineProperty(window, "crypto", previousCrypto);
  else delete window.crypto;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

async function render(page, url) {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[url]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        {page}
      </MemoryRouter>
    );
  });
}

function button(label) {
  const element = [...container.querySelectorAll("button")]
    .find(item => item.textContent.trim() === label);
  if (!element) {
    const message = container.querySelector('[role="alert"]')?.textContent?.trim();
    throw new Error(`Missing button ${label}: ${message || "no alert shown"}`);
  }
  return element;
}

async function click(label) {
  const element = button(label);
  expect(element.disabled).toBe(false);
  await act(async () => { element.click(); });
}

async function step(label, expected) {
  await click(label);
  const message = container.querySelector('[role="alert"]')?.textContent?.trim();
  if (mockSteps.footer.step !== expected) {
    throw new Error(`Expected step ${expected}: ${message || "no alert shown"}`);
  }
}

async function settleTimers() {
  await act(async () => { jest.advanceTimersByTime(1000); });
}

const guest = {
  phone: "9876543210",
  guest_name: "HMS Regression Test",
  email: "hms@example.test"
};
const dates = { check_in: "2099-06-15", check_out: "2099-06-16" };
const advance = {
  mode: "advance", amount: "200", payment_method: "cash", notes: "Test advance"
};

async function reachPayment() {
  bookingApi.lookupCustomer.mockResolvedValue({ data: { found: false } });
  bookingApi.getAvailableRooms.mockResolvedValue({ data: { data: [room] } });
  bookingApi.quoteBooking.mockResolvedValue({
    data: { data: { rooms: [{ room_id: 201, total_amount: 1500 }] } }
  });

  await render(<BookingDesk />, "/booking-desk");
  await act(async () => {
    for (const [key, value] of Object.entries(guest)) mockSteps.guest.updateGuest(key, value);
  });
  await settleTimers();
  await step("Continue", 2);

  await act(async () => {
    for (const [key, value] of Object.entries(dates)) mockSteps.stay.updateBooking(key, value);
  });
  await settleTimers();
  const selected = mockSteps.stay.availableRooms.find(row => Number(row.room_id) === 201);
  expect(selected).toBeDefined();
  await act(async () => { mockSteps.stay.addRoom(selected); });
  await settleTimers();
  await step("Continue", 3);
}

test("HMS-053 preserves the wizard draft through Back and Continue", async () => {
  await reachPayment();

  function verifyReview() {
    expect(mockSteps.review.guest).toMatchObject(guest);
    expect(mockSteps.review.booking).toMatchObject({ ...dates, special_request: "Draft note" });
    expect(mockSteps.review.selectedRooms.map(row => Number(row.room_id))).toEqual([201]);
    expect(mockSteps.review.payment).toMatchObject(advance);
  }

  await act(async () => {
    mockSteps.payment.updateBooking("special_request", "Draft note");
    for (const [key, value] of Object.entries(advance)) mockSteps.payment.updatePayment(key, value);
  });
  await settleTimers();
  await step("Continue", 4);
  verifyReview();

  await step("Back", 3);
  expect(mockSteps.payment.payment).toMatchObject(advance);
  await step("Back", 2);
  expect(mockSteps.stay.booking).toMatchObject(dates);
  expect(mockSteps.stay.selectedRooms.map(row => Number(row.room_id))).toEqual([201]);
  await step("Back", 1);
  expect(mockSteps.guest.guest).toMatchObject(guest);

  await step("Continue", 2);
  await settleTimers();
  await step("Continue", 3);
  await settleTimers();
  await step("Continue", 4);
  verifyReview();
  expect(bookingApi.createBooking).not.toHaveBeenCalled();
});

test("HMS-054 blocks a rapid repeat submit and releases the guard after rejection", async () => {
  const pending = [];
  const failure = Object.assign(new Error("Test booking was rejected"), {
    response: { status: 400, data: { code: "INVALID_BOOKING_DETAILS" } }
  });
  bookingApi.createBooking.mockImplementation(() => new Promise((resolve, reject) => {
    pending.push(reject);
  }));

  try {
    await reachPayment();
    await step("Continue", 4);
    const submit = mockSteps.footer.onSubmit;
    await act(async () => { submit(); submit(); });
    expect(bookingApi.createBooking).toHaveBeenCalledTimes(1);
    expect(button("Saving...").disabled).toBe(true);

    await act(async () => { pending[0](failure); });
    await click("Confirm Reservation");
    expect(bookingApi.createBooking).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => { pending.forEach(reject => reject(failure)); });
  }
});

test("HMS-060 refreshes the hotel-wide badge after approval and decline", async () => {
  jest.spyOn(window, "confirm").mockReturnValue(true);
  let count = 27;
  let failCount = false;
  let listLoads = 0;
  const rows = [
    { request_id: 601, full_name: "Approve Test", phone: "9876543210" },
    { request_id: 602, full_name: "Decline Test", phone: "9876543211" }
  ].map(row => ({
    ...row, status: "pending", room_type: room.room_type, ...dates, guests: 1
  }));

  apiClient.get.mockImplementation(async url => {
    if (url === "/admin/context") {
      if (failCount) throw new Error("Test count request failed");
      return { data: { success: true, pendingRequests: count } };
    }
    if (url === "/customer-requests") {
      listLoads += 1;
      return { data: { success: true, data: rows.map(row => ({ ...row })) } };
    }
    if (url === "/rooms/available") return { data: { data: [room] } };
    throw new Error(`Unexpected GET ${url}`);
  });
  apiClient.post.mockImplementation(async (url, payload) => {
    expect(url).toBe("/bookings");
    expect(payload.source_request_id).toBe(601);
    expect(payload.rooms[0].room_id).toBe(room.room_id);
    rows[0].status = "approved";
    count -= 1;
    return { data: { success: true } };
  });
  apiClient.patch.mockImplementation(async url => {
    expect(url).toBe("/customer-requests/602/decline");
    rows[1].status = "declined";
    count -= 1;
    return { data: { success: true } };
  });

  function Workspace() {
    const [pending, syncPendingRequests] = React.useState(0);
    return <><output>{pending}</output><Outlet context={{ syncPendingRequests }} /></>;
  }

  async function select(selector, value) {
    const control = container.querySelector(selector);
    expect(control).not.toBeNull();
    expect(control.disabled).toBe(false);
    await act(async () => {
      control.value = value;
      control.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  const badge = () => Number(container.querySelector("output").textContent);
  await render(
    <Routes>
      <Route element={<Workspace />}>
        <Route path="/notifications" element={<CustomerRequests />} />
      </Route>
    </Routes>, "/notifications"
  );

  expect(badge()).toBe(27);
  await select(".cr-status-filter select", "pending");
  count = 28;
  await click("Refresh");
  expect(badge()).toBe(28);

  await select('select[aria-label="Choose room for Approve Test"]', String(room.room_id));
  await click("Approve");
  expect(apiClient.post).toHaveBeenCalledTimes(1);
  expect(badge()).toBe(27);

  await click("Decline");
  expect(apiClient.patch).toHaveBeenCalledTimes(1);
  expect(badge()).toBe(26);

  failCount = true;
  const before = listLoads;
  await click("Refresh");
  expect(listLoads).toBe(before + 1);
  expect(badge()).toBe(26);
});
