const db = require("../config/db");
const promisePool = db.promisePool; // needed for the transactional approve flow below


/* ============================================================
   PUBLIC QR HELPERS

   The public token resolves the hotel on the server.
   The browser never sends or chooses hotel_id.
============================================================ */

async function findActiveQrHotelByToken(
  publicToken
) {
  const [rows] =
    await promisePool.query(
      `
        SELECT
          qr.hotel_id,
          h.hotel_name,
          h.hotel_type,
          h.star_rating

        FROM qr_codes qr

        INNER JOIN hotels h
          ON h.hotel_id =
            qr.hotel_id

        WHERE qr.public_token = ?
          AND qr.status = 'active'
          AND h.status = 'active'

        LIMIT 1
      `,
      [
        publicToken,
      ]
    );

  return rows[0] || null;
}


async function getHotelRoomTypes(
  hotelId
) {
  const [rows] =
    await promisePool.query(
      `
        SELECT DISTINCT
          TRIM(room_type) AS room_type

        FROM rooms

        WHERE hotel_id = ?
          AND room_type IS NOT NULL
          AND TRIM(room_type) <> ''

        ORDER BY
          room_type ASC
      `,
      [
        hotelId,
      ]
    );

  return rows
    .map(
      (row) =>
        String(
          row.room_type || ""
        ).trim()
    )
    .filter(Boolean);
}

// ===============================
// Create Customer Room Request
// ===============================

const { createHash } = require("node:crypto");
const publicQrAttempts = new Map();
const publicQrSubmissions = new Map();
const publicQrLimits = {
  room_type: 100, full_name: 150, phone: 30, email: 191, gender: 20,
  nationality: 100, address: 5000, check_in: 10, check_out: 10,
  special_request: 5000
};

function cleanPublicQrRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const clean = {};
  for (const [key, limit] of Object.entries(publicQrLimits)) {
    const value = body[key];
    if (value != null && typeof value !== "string") return null;
    clean[key] = (value ?? "").trim();
    if ([...clean[key]].length > limit) return null;
  }

  if (!clean.full_name || !clean.room_type) return null;
  if (!/^\+?[\d ().-]+$/.test(clean.phone)) return null;
  const digits = clean.phone.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  if (clean.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email)) return null;
  if (clean.gender && !["Male", "Female", "Other"].includes(clean.gender)) return null;

  for (const key of ["check_in", "check_out"]) {
    const value = clean[key];
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return null;
    const date = new Date(value + "T00:00:00Z");
    if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) return null;
  }
  if (clean.check_out <= clean.check_in) return null;

  const guests = body.guests == null || body.guests === "" ? 1 : body.guests;
  if (typeof guests !== "number" &&
      !(typeof guests === "string" && /^\d{1,2}$/.test(guests.trim()))) return null;
  clean.guests = Number(guests);
  if (!Number.isInteger(clean.guests) || clean.guests < 1 || clean.guests > 20) return null;
  return clean;
}

function allowPublicQrAttempt(client, token, now) {
  for (const [key, entry] of publicQrAttempts) {
    if (entry.expiresAt <= now) publicQrAttempts.delete(key);
  }
  const limits = [["client:" + client, 30], ["token:" + token, 120]];
  const newKeys = limits.filter(([key]) => !publicQrAttempts.has(key)).length;
  if (publicQrAttempts.size + newKeys > 10000) return false;
  if (limits.some(([key, max]) => (publicQrAttempts.get(key)?.count ?? 0) >= max)) return false;
  for (const [key] of limits) {
    const current = publicQrAttempts.get(key) ?? { count: 0, expiresAt: now + 60000 };
    current.count++;
    publicQrAttempts.set(key, current);
  }
  return true;
}

function guardPublicQrSubmission(req, res, next) {
  const token = String(req.params.publicToken || "").trim();
  const now = Date.now();
  const client = req.ip || req.socket?.remoteAddress || "unknown";
  if (!token || token.length > 255) {
    return res.status(400).json({ success: false, message: "Invalid QR token." });
  }
  if (!allowPublicQrAttempt(client, token, now)) {
    res.set("Retry-After", "60");
    return res.status(429).json({ success: false, message: "Too many requests. Try again shortly." });
  }

  const clean = cleanPublicQrRequest(req.body);
  if (!clean) {
    return res.status(400).json({
      success: false,
      message: "Check the required fields, phone, email, dates, and guest count (1?20)."
    });
  }
  req.body = clean;

  for (const [key, entry] of publicQrSubmissions) {
    if (entry.expiresAt <= now) publicQrSubmissions.delete(key);
  }
  const key = createHash("sha256").update(JSON.stringify([token, clean])).digest("hex");
  const existing = publicQrSubmissions.get(key);
  if (existing?.body) return res.status(201).json(existing.body);
  if (existing || publicQrSubmissions.size >= 2000) {
    res.set("Retry-After", "2");
    return res.status(429).json({ success: false, message: "Please wait and retry shortly." });
  }

  const entry = { expiresAt: Infinity, body: null };
  publicQrSubmissions.set(key, entry);
  const sendJson = res.json.bind(res);
  res.json = function (body) {
    if (res.statusCode === 201 && body?.success) {
      entry.body = body;
      entry.expiresAt = Date.now() + 30000;
    } else {
      publicQrSubmissions.delete(key);
    }
    return sendJson(body);
  };
  return next();
}

const createPublicQrRequest = async (req, res) => {
  const publicToken = String(req.params.publicToken || "").trim();

  const {
    room_type,
    full_name,
    phone,
    email,
    gender,
    nationality,
    address,
    check_in,
    check_out,
    guests,
    special_request,
  } = req.body || {};

  if (!publicToken) {
    return res.status(400).json({
      success: false,
      message: "QR token is required.",
    });
  }

  if (
    !full_name ||
    !phone ||
    !room_type ||
    !check_in ||
    !check_out
  ) {
    return res.status(400).json({
      success: false,
      message: "Please fill all required fields.",
    });
  }

  function isCalendarDate(value) {
    if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }
    const date = new Date(value + "T00:00:00.000Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  if (!isCalendarDate(check_in) || !isCalendarDate(check_out)) {
    return res.status(400).json({
      success: false,
      message: "Check-in and check-out dates are invalid.",
    });
  }

  if (check_out <= check_in) {
    return res.status(400).json({
      success: false,
      message: "Check-out date must be after check-in date.",
    });
  }

  const guestCount =
    guests === undefined ||
    guests === null ||
    guests === ""
      ? 1
      : Number(guests);

  if (!Number.isInteger(guestCount) || guestCount < 1) {
    return res.status(400).json({
      success: false,
      message: "Guests must be at least 1.",
    });
  }

  try {
    const qrHotel =
      await findActiveQrHotelByToken(
        publicToken
      );

    if (!qrHotel) {
      return res.status(404).json({
        success: false,
        message: "This QR code is invalid or inactive.",
      });
    }

    const hotelId =
      Number(
        qrHotel.hotel_id
      );

    const roomTypes =
      await getHotelRoomTypes(
        hotelId
      );

    const requestedRoomType =
      String(
        room_type || ""
      ).trim();

    const canonicalRoomType =
      roomTypes.find(
        (candidate) =>
          candidate.toLowerCase() ===
          requestedRoomType.toLowerCase()
      );

    if (!canonicalRoomType) {
      return res.status(400).json({
        success: false,
        message:
          "Please select a valid room type for this hotel.",
      });
    }

    const [result] = await promisePool.query(
      `
        INSERT INTO customer_requests (
          hotel_id,
          room_type,
          full_name,
          phone,
          email,
          gender,
          nationality,
          address,
          check_in,
          check_out,
          guests,
          special_request
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        hotelId,
        canonicalRoomType,
        full_name.trim(),
        phone.trim(),
        email || null,
        gender || null,
        nationality || null,
        address || null,
        check_in,
        check_out,
        guestCount,
        special_request || null,
      ]
    );

    return res.status(201).json({
      success: true,
      message: "Room request submitted successfully.",
      requestId: result.insertId,
    });
  } catch (err) {
    console.error("Create customer request error:", err.code || "UNKNOWN_ERROR");

    return res.status(500).json({
      success: false,
      message: "Unable to submit the room request.",
    });
  }
};


/* ============================================================
   PUBLIC QR REQUEST CONTEXT

   Safe public information only:
   - hotel name
   - hotel type
   - star rating
   - actual room types configured for that hotel

   No hotel_id or internal IDs are returned.
============================================================ */

exports.createRequest = async (req, res) => {
  try {
    return await guardPublicQrSubmission(req, res, () => createPublicQrRequest(req, res));
  } catch (error) {
    console.error("Public QR request failed:", error.code || "UNKNOWN_ERROR");
    return res.status(500).json({ success: false, message: "Unable to submit the room request." });
  }
};

exports.getPublicRequestContext = async (
  req,
  res
) => {
  const publicToken =
    String(
      req.params.publicToken ||
      ""
    ).trim();

  if (!publicToken) {
    return res.status(400).json({
      success: false,
      message:
        "QR token is required.",
    });
  }

  try {
    const qrHotel =
      await findActiveQrHotelByToken(
        publicToken
      );

    if (!qrHotel) {
      return res.status(404).json({
        success: false,
        message:
          "This QR code is invalid or inactive.",
      });
    }

    const roomTypes =
      await getHotelRoomTypes(
        Number(
          qrHotel.hotel_id
        )
      );

    return res.json({
      success: true,

      data: {
        hotelName:
          qrHotel.hotel_name,

        hotelType:
          qrHotel.hotel_type ||
          null,

        starRating:
          qrHotel.star_rating ===
            null ||
          qrHotel.star_rating ===
            undefined
            ? null
            : Number(
                qrHotel.star_rating
              ),

        roomTypes,
      },
    });
  } catch (err) {
    console.error(
      "Get public QR request context error:",
      err
    );

    return res.status(500).json({
      success: false,
      message:
        "Unable to load this hotel request form.",
    });
  }
};


exports.getHotelQrToken = async (req, res) => {
  const hotelId = Number(req.dbUser.hotelId);

  if (!Number.isInteger(hotelId) || hotelId < 1) {
    return res.status(403).json({
      success: false,
      message: "Hotel context is unavailable.",
    });
  }

  try {
    const [rows] = await promisePool.query(
      `
        SELECT public_token, status
        FROM qr_codes
        WHERE hotel_id = ?
        LIMIT 1
      `,
      [hotelId]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "QR code is not configured for this hotel.",
      });
    }

    if (rows[0].status !== "active") {
      return res.status(409).json({
        success: false,
        message: "The hotel QR code is inactive.",
      });
    }

    return res.json({
      success: true,
      data: {
        publicToken: rows[0].public_token,
        status: rows[0].status,
      },
    });
  } catch (err) {
    console.error("Get hotel QR token error:", err);

    return res.status(500).json({
      success: false,
      message: "Unable to load the hotel QR code.",
    });
  }
};

// ===============================
// Get All Requests
// ===============================
exports.getRequests = async (req, res) => {
  const hotelId = Number(req.dbUser.hotelId);

  try {
    const [rows] = await promisePool.query(
      `
        SELECT
          request_id,
          hotel_id,
          room_type,
          full_name,
          phone,
          email,
          gender,
          nationality,
          address,
          DATE_FORMAT(check_in,'%Y-%m-%d') AS check_in,
          DATE_FORMAT(check_out,'%Y-%m-%d') AS check_out,
          guests,
          special_request,
          status,
          assigned_room_id,
          (
            SELECT r.room_number
            FROM rooms r
            WHERE r.room_id = customer_requests.assigned_room_id
              AND r.hotel_id = customer_requests.hotel_id
            LIMIT 1
          ) AS assigned_room_number,
          handled_by_admin_id,
          updated_by_admin_id,
          handled_at,
          (
            EXISTS (
              SELECT 1 FROM customer_request_reads receipt
               WHERE receipt.hotel_id = customer_requests.hotel_id
                 AND receipt.request_id = customer_requests.request_id
                 AND receipt.admin_id = ?
            ) OR COALESCE(customer_requests.handled_by_admin_id = ?, 0)
          ) AS seen,
          created_at,
          updated_at
        FROM customer_requests
        WHERE hotel_id = ?
        ORDER BY created_at DESC
      `,
      [Number(req.dbUser.adminId), Number(req.dbUser.adminId), hotelId]
    );

    return res.json({
      success: true,
      data: rows,
    });
  } catch (err) {
    console.error("Get customer requests error:", err);

    return res.status(500).json({
      success: false,
      message: "Unable to load customer requests.",
    });
  }
};

// ===============================
// Get Single Request
// ===============================
exports.getRequestById = async (req, res) => {
  const hotelId = Number(req.dbUser.hotelId);
  const requestId = Number(req.params.id);

  if (!Number.isInteger(requestId) || requestId < 1) {
    return res.status(400).json({
      success: false,
      message: "Invalid request ID.",
    });
  }

  try {
    const [rows] = await promisePool.query(
      `
        SELECT
          request_id,
          hotel_id,
          room_type,
          full_name,
          phone,
          email,
          gender,
          nationality,
          address,
          DATE_FORMAT(check_in,'%Y-%m-%d') AS check_in,
          DATE_FORMAT(check_out,'%Y-%m-%d') AS check_out,
          guests,
          special_request,
          status,
          assigned_room_id,
          (
            SELECT r.room_number
            FROM rooms r
            WHERE r.room_id = customer_requests.assigned_room_id
              AND r.hotel_id = customer_requests.hotel_id
            LIMIT 1
          ) AS assigned_room_number,
          handled_by_admin_id,
          updated_by_admin_id,
          handled_at,
          (
            EXISTS (
              SELECT 1 FROM customer_request_reads receipt
               WHERE receipt.hotel_id = customer_requests.hotel_id
                 AND receipt.request_id = customer_requests.request_id
                 AND receipt.admin_id = ?
            ) OR COALESCE(customer_requests.handled_by_admin_id = ?, 0)
          ) AS seen,
          created_at,
          updated_at
        FROM customer_requests
        WHERE hotel_id = ?
          AND request_id = ?
        LIMIT 1
      `,
      [Number(req.dbUser.adminId), Number(req.dbUser.adminId), hotelId, requestId]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Request not found.",
      });
    }

    return res.json({
      success: true,
      data: rows[0],
    });
  } catch (err) {
    console.error("Get customer request error:", err);

    return res.status(500).json({
      success: false,
      message: "Unable to load the customer request.",
    });
  }
};

// ===============================
// Update Status (generic — kept for backward compatibility)
// ===============================
exports.updateStatus = async (req, res) => {
  const hotelId = Number(req.dbUser.hotelId);
  const adminId = Number(req.dbUser.adminId);
  const requestId = Number(req.params.id);
  const status = String(req.body?.status || "").trim().toLowerCase();

  if (!Number.isInteger(requestId) || requestId < 1) {
    return res.status(400).json({
      success: false,
      message: "Invalid request ID.",
    });
  }

  if (!["pending", "declined"].includes(status)) {
    return res.status(400).json({
      success: false,
      message: "Only pending or declined status can be set through this endpoint.",
    });
  }

  try {
    const [result] = await promisePool.query(
      `
        UPDATE customer_requests
        SET
          status = ?,
          updated_by_admin_id = ?,
          handled_by_admin_id = CASE WHEN ?='declined' THEN ? ELSE handled_by_admin_id END,
          handled_at = CASE WHEN ?='declined' THEN NOW() ELSE handled_at END
        WHERE hotel_id = ?
          AND request_id = ?
          AND status <> 'approved'
      `,
      [
        status,
        adminId,
        status,
        adminId,
        status,
        hotelId,
        requestId,
      ]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Request not found or cannot be changed.",
      });
    }

    return res.json({
      success: true,
      message: "Status updated successfully.",
    });
  } catch (err) {
    console.error("Update customer request status error:", err);

    return res.status(500).json({
      success: false,
      message: "Unable to update request status.",
    });
  }
};

// ===============================
// Approve Request — admin allocates a room here
// Creates/matches the customer, creates the booking, marks the room
// occupied, and marks the request approved — all in one transaction.
// ===============================
exports.approveRequest = async (req, res) => {
  return res.status(409).json({
    success: false,
    code: "USE_CANONICAL_BOOKING_FLOW",
    message: "Convert this request through the booking flow. Direct request approval is disabled.",
  });
};

// ===============================
// Decline Request
// ===============================
exports.declineRequest = async (req, res) => {
  const hotelId = Number(req.dbUser.hotelId);
  const adminId = Number(req.dbUser.adminId);
  const requestId = Number(req.params.id);

  if (!Number.isInteger(requestId) || requestId < 1) {
    return res.status(400).json({
      success: false,
      message: "Invalid request ID.",
    });
  }

  try {
    const [result] = await promisePool.query(
      `
        UPDATE customer_requests
        SET
          status = 'declined',
          handled_by_admin_id = ?,
          updated_by_admin_id = ?,
          handled_at = NOW(),
          seen = 1
        WHERE hotel_id = ?
          AND request_id = ?
          AND status = 'pending'
      `,
      [adminId, adminId, hotelId, requestId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Pending request not found.",
      });
    }

    const [rows] = await promisePool.query(
      `
        SELECT
          request_id,
          hotel_id,
          room_type,
          full_name,
          phone,
          email,
          gender,
          nationality,
          address,
          DATE_FORMAT(check_in,'%Y-%m-%d') AS check_in,
          DATE_FORMAT(check_out,'%Y-%m-%d') AS check_out,
          guests,
          special_request,
          status,
          assigned_room_id,
          (
            SELECT r.room_number
            FROM rooms r
            WHERE r.room_id = customer_requests.assigned_room_id
              AND r.hotel_id = customer_requests.hotel_id
            LIMIT 1
          ) AS assigned_room_number,
          handled_by_admin_id,
          updated_by_admin_id,
          handled_at,
          (
            EXISTS (
              SELECT 1 FROM customer_request_reads receipt
               WHERE receipt.hotel_id = customer_requests.hotel_id
                 AND receipt.request_id = customer_requests.request_id
                 AND receipt.admin_id = ?
            ) OR COALESCE(customer_requests.handled_by_admin_id = ?, 0)
          ) AS seen,
          created_at,
          updated_at
        FROM customer_requests
        WHERE hotel_id = ?
          AND request_id = ?
        LIMIT 1
      `,
      [Number(req.dbUser.adminId), Number(req.dbUser.adminId), hotelId, requestId]
    );

    return res.json({
      success: true,
      message: "Request declined.",
      data: rows[0] || null,
    });
  } catch (err) {
    console.error("Decline customer request error:", err);

    return res.status(500).json({
      success: false,
      message: "Unable to decline the request.",
    });
  }
};

// ===============================
// Mark Seen
// ===============================
exports.markSeen = async (req, res) => {
  const hotelId = Number(req.dbUser.hotelId);
  const adminId = Number(req.dbUser.adminId);
  const requestId = Number(req.params.id);

  if (!Number.isInteger(requestId) || requestId < 1) {
    return res.status(400).json({ success: false, message: "Invalid request ID." });
  }

  try {
    const [result] = await promisePool.query(
      `INSERT INTO customer_request_reads (hotel_id, request_id, admin_id)
       SELECT hotel_id, request_id, ? FROM customer_requests
        WHERE hotel_id = ? AND request_id = ?
       ON DUPLICATE KEY UPDATE first_seen_at = customer_request_reads.first_seen_at`,
      [adminId, hotelId, requestId]
    );

    if (result.affectedRows === 0) {
      const [rows] = await promisePool.query(
        "SELECT 1 FROM customer_requests WHERE hotel_id = ? AND request_id = ?",
        [hotelId, requestId]
      );
      if (!rows.length) {
        return res.status(404).json({ success: false, message: "Request not found." });
      }
    }

    return res.json({ success: true });
  } catch (err) {
    console.error("Mark customer request seen error:", err);
    return res.status(500).json({ success: false, message: "Unable to update the request." });
  }
}

// ===============================
// Delete Request
// ===============================
exports.deleteRequest = async (req, res) => {
  const hotelId = Number(req.dbUser.hotelId);
  const requestId = Number(req.params.id);

  if (!Number.isInteger(requestId) || requestId < 1) {
    return res.status(400).json({
      success: false,
      message: "Invalid request ID.",
    });
  }

  try {
    const [result] = await promisePool.query(
      `
        DELETE FROM customer_requests
        WHERE hotel_id = ?
          AND request_id = ?
          AND status IN ('pending','declined')
      `,
      [hotelId, requestId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Request not found or its history must be preserved.",
      });
    }

    return res.json({
      success: true,
      message: "Request deleted successfully.",
    });
  } catch (err) {
    console.error("Delete customer request error:", err);

    return res.status(500).json({
      success: false,
      message: "Unable to delete the request.",
    });
  }
};