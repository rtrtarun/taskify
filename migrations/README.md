# Migrations

This folder holds the SQL migrations. [golang-migrate](https://github.com/golang-migrate/migrate) applies them.

- The file names are `NNNNNN_name.up.sql` and `NNNNNN_name.down.sql`.
- Each migration has a down script that works.
- To apply the migrations, run `make migrate-up`. To roll back one step, run `make migrate-down`.

Milestone M1 added the first migration, `000001_init_tasks`.
