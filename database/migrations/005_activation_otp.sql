-- ============================================================================
-- Migration 005: Mobile OTP Activation & Temporary Password Flow
-- ============================================================================

USE college_result_analysis;

DROP PROCEDURE IF EXISTS sp_migrate_005;
DELIMITER $$
CREATE PROCEDURE sp_migrate_005()
BEGIN
  -- 1. Add activation_expires_at to users if not exists
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'activation_expires_at'
  ) THEN
    ALTER TABLE users ADD COLUMN activation_expires_at DATETIME NULL AFTER account_status;
  END IF;

  -- 2. Ensure otp_challenges purpose supports ACTIVATION
  BEGIN
    DECLARE v_col_type VARCHAR(100);
    SELECT COLUMN_TYPE INTO v_col_type
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'otp_challenges' AND COLUMN_NAME = 'purpose';

    IF v_col_type LIKE 'enum%' THEN
      ALTER TABLE otp_challenges MODIFY COLUMN purpose ENUM('LOGIN', 'PASSWORD_RESET', 'ACTIVATION', '2FA') NOT NULL;
    END IF;
  END;

  -- 3. Ensure onboarding_tokens token_purpose supports ACTIVATION_SESSION
  BEGIN
    DECLARE v_token_type VARCHAR(100);
    SELECT COLUMN_TYPE INTO v_token_type
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'onboarding_tokens' AND COLUMN_NAME = 'token_purpose';

    IF v_token_type LIKE 'enum%' THEN
      ALTER TABLE onboarding_tokens MODIFY COLUMN token_purpose ENUM('ACTIVATION_CODE', 'PASSWORD_RESET', 'ACTIVATION_SESSION') NOT NULL;
    END IF;
  END;
END$$
DELIMITER ;

CALL sp_migrate_005();
DROP PROCEDURE IF EXISTS sp_migrate_005;
