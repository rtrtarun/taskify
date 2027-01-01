# Migrations

This folder holds the SQL migrations. [golang-migrate](https://github.com/golang-migrate/migrate) applies them.

- The file names are `NNNNNN_name.up.sql` and `NNNNNN_name.down.sql`.
- Each migration has a down script that works.
- To apply the migrations, run `make migrate-up`. To roll back one step, run `make migrate-down`.

Milestone M1 added the first migration, `000001_init_tasks`.

Milestone M17 added `000011_live_events`. It adds no table. It adds trigger functions (`taskify_live_*`) that send `NOTIFY taskify_live` when a task, a comment, a dependency, or an agent job changes (architecture section 9.6). The down script removes the triggers and the functions. The repository test examines that no `taskify_live` function stays after the down script.
