module.exports = function enforceAppointmentRoles(sequelize) {
  return sequelize.query(`
    CREATE OR REPLACE FUNCTION his_check_appointment_roles() RETURNS trigger LANGUAGE plpgsql AS $role$
    BEGIN
      PERFORM 1 FROM "users" WHERE id = NEW.patient_id AND role = 'user' FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Appointment patient must have the user role' USING ERRCODE = '23514';
      END IF;
      PERFORM 1 FROM "users" WHERE id = NEW.doctor_id AND role = 'doctor' FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Appointment doctor must have the doctor role' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END;
    $role$;
    DROP TRIGGER IF EXISTS his_check_appointment_roles ON "appointments";
    CREATE TRIGGER his_check_appointment_roles
      BEFORE INSERT OR UPDATE OF patient_id, doctor_id ON "appointments"
      FOR EACH ROW EXECUTE FUNCTION his_check_appointment_roles();

    CREATE OR REPLACE FUNCTION his_keep_appointment_roles() RETURNS trigger LANGUAGE plpgsql AS $role$
    BEGIN
      IF (NEW.role <> 'user' AND EXISTS (SELECT 1 FROM "appointments" WHERE patient_id = NEW.id))
        OR (NEW.role <> 'doctor' AND EXISTS (SELECT 1 FROM "appointments" WHERE doctor_id = NEW.id))
      THEN
        RAISE EXCEPTION 'User role is required by an existing appointment' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END;
    $role$;
    DROP TRIGGER IF EXISTS his_keep_appointment_roles ON "users";
    CREATE TRIGGER his_keep_appointment_roles
      BEFORE UPDATE OF role ON "users" FOR EACH ROW
      WHEN (OLD.role IS DISTINCT FROM NEW.role)
      EXECUTE FUNCTION his_keep_appointment_roles();
  `);
};
