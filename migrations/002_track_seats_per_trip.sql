-- Tracks seats per trip and records every payment attempt. Run it after 001.
-- Safe to run more than once: the old data is only converted the first time.
--
-- Before this, booking a seat marked it 'Unavailable' for every trip. Now a seat is taken
-- on a trip by a paid booking, or by a pending one until its holdExpiresAt. seats.status
-- only says whether the seat can be sold at all.
--
-- The first run makes every seat that was ever booked 'Available' again. If staff also
-- took one of those seats out of service, set it back to 'Unavailable' afterwards.
-- Old unpaid bookings get no hold, so their seats are released.

SET @firstRun = NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'bookings' AND column_name = 'holdExpiresAt'
);

CREATE TABLE IF NOT EXISTS payments (
    id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
    bookingId INT UNSIGNED NOT NULL,
    FOREIGN KEY (bookingId) REFERENCES bookings(id),
    reference VARCHAR(255) NOT NULL UNIQUE,
    amountKobo INT UNSIGNED NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'initialized',
    createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

UPDATE seats SET status = 'Available'
WHERE @firstRun AND id IN (SELECT seatId FROM bookedSeats);

INSERT IGNORE INTO payments (bookingId, reference, amountKobo, status)
SELECT b.id, b.paymentReference, ROUND(SUM(bs.amount) * 100), b.paymentStatus
FROM bookings b
JOIN bookedSeats bs ON bs.bookingId = b.id
WHERE @firstRun AND b.paymentReference IS NOT NULL
GROUP BY b.id, b.paymentReference, b.paymentStatus
HAVING SUM(bs.amount) > 0;

-- Last, so a run that stops halfway is still treated as the first one
SET @ddl = IF(@firstRun, 'ALTER TABLE bookings ADD COLUMN holdExpiresAt TIMESTAMP NULL', 'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
