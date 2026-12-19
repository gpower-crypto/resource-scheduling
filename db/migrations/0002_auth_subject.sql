ALTER TABLE membership ADD CONSTRAINT membership_auth_user_fk FOREIGN KEY(user_id) REFERENCES "user"(id);
