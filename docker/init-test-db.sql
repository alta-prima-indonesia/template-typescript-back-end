-- Runs once, when the db volume is first created: the test database next to the development one.
-- tests/setup.ts refuses any database whose name does not contain "test"
CREATE DATABASE app_test OWNER app;
