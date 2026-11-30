module.exports = function enforceBillingConstraints(sequelize) {
  return sequelize.query(`
    DO $billing$
    BEGIN
      PERFORM pg_advisory_xact_lock(hashtext('his-billing-constraints'));
      IF NOT EXISTS (SELECT 1 FROM pg_constraint
        WHERE conrelid = 'invoice_items'::regclass AND conname = 'his_invoice_item_valid') THEN
        ALTER TABLE invoice_items ADD CONSTRAINT his_invoice_item_valid CHECK (
          ((item_type = 'service' AND service_id IS NOT NULL AND medication_id IS NULL)
            OR (item_type = 'medication' AND medication_id IS NOT NULL AND service_id IS NULL))
          AND quantity > 0 AND unit_price >= 0 AND line_total = unit_price * quantity
        );
        ALTER TABLE service_catalog ADD CONSTRAINT his_service_price_valid CHECK (unit_price >= 0);
        ALTER TABLE invoices ADD CONSTRAINT his_invoice_amounts_valid CHECK (
          subtotal_amount >= 0 AND discount_amount >= 0 AND tax_amount >= 0 AND total_amount >= 0
          AND total_amount = subtotal_amount - discount_amount + tax_amount
        );
        ALTER TABLE payments ADD CONSTRAINT his_payment_amount_valid CHECK (amount_paid > 0);
      END IF;
    END;
    $billing$;

    CREATE OR REPLACE FUNCTION his_check_invoice_patient() RETURNS trigger LANGUAGE plpgsql AS $billing$
    BEGIN
      PERFORM 1 FROM users WHERE id = NEW.patient_id AND role = 'user' FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Invoice patient must have the user role' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END;
    $billing$;
    DROP TRIGGER IF EXISTS his_check_invoice_patient ON invoices;
    CREATE TRIGGER his_check_invoice_patient
      BEFORE INSERT OR UPDATE OF patient_id ON invoices
      FOR EACH ROW EXECUTE FUNCTION his_check_invoice_patient();

    CREATE OR REPLACE FUNCTION his_keep_invoice_patient_role() RETURNS trigger LANGUAGE plpgsql AS $billing$
    BEGIN
      IF NEW.role <> 'user' AND EXISTS (SELECT 1 FROM invoices WHERE patient_id = NEW.id) THEN
        RAISE EXCEPTION 'User role is required by an existing invoice' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END;
    $billing$;
    DROP TRIGGER IF EXISTS his_keep_invoice_patient_role ON users;
    CREATE TRIGGER his_keep_invoice_patient_role
      BEFORE UPDATE OF role ON users FOR EACH ROW
      WHEN (OLD.role IS DISTINCT FROM NEW.role)
      EXECUTE FUNCTION his_keep_invoice_patient_role();
  `);
};
