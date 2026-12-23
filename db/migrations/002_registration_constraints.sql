ALTER TABLE registrations
  ADD CONSTRAINT registrations_event_student_unique UNIQUE (event_id, student_id);

CREATE INDEX registrations_event_status_id_idx
  ON registrations (event_id, status, id);
