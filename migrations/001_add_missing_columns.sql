-- Adds the columns the server needs to a database made from an older train_ticketing.sql.
-- Columns that already exist are left alone, so this is safe to run more than once.
-- After it runs, link each old schedule to a train (trainId) and each old fare to an
-- amount (amountId); schedules and fares without them can't be booked.

SET @ddl = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'schedules' AND column_name = 'trainId'),
    'DO 0',
    'ALTER TABLE schedules ADD COLUMN trainId INT UNSIGNED, ADD FOREIGN KEY (trainId) REFERENCES trains(id)'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'fares' AND column_name = 'amountId'),
    'DO 0',
    'ALTER TABLE fares ADD COLUMN amountId INT UNSIGNED, ADD FOREIGN KEY (amountId) REFERENCES amounts(id)'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'bookings' AND column_name = 'status'),
    'DO 0',
    'ALTER TABLE bookings ADD COLUMN status VARCHAR(50) NOT NULL DEFAULT ''Pending'''
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'bookings' AND column_name = 'paymentStatus'),
    'DO 0',
    'ALTER TABLE bookings ADD COLUMN paymentStatus VARCHAR(50) NOT NULL DEFAULT ''unpaid'''
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'bookings' AND column_name = 'paymentReference'),
    'DO 0',
    'ALTER TABLE bookings ADD COLUMN paymentReference VARCHAR(255)'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
