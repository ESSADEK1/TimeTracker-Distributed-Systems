# Contributing

This repository is developed by a team of 3-4 students. GitHub is mandatory for versioning, collaboration and
tracking individual contributions, so history matters: it is part of the grade.

## Rules

1. **Never commit directly to `main`.** Work on a branch and open a pull request.
2. **One branch per task**, named `<type>/<area>-<short-description>`:
   `feat/time-outbox-relay`, `fix/gateway-rate-limit`, `docs/uml-sequence`, `test/k6-replicas`.
3. **Every pull request is reviewed by at least one other team member** and must pass CI (`go vet`, `go test`, frontend lint/build, Compose build).
4. **Small, frequent commits** made by the person who wrote the change, with their own name and e-mail
   (`git config user.name`, `git config user.email`). Do not squash a whole team's work into one author.
5. **Never rewrite or fake history** (no `git rebase` on shared branches after pushing, no force-push to `main`, no back-dated commits). The history is evidence of the work.
6. **No secrets in git.** `.env` is ignored; only `.env.example` with development placeholders is committed.

## Commit messages

Imperative mood, area first, optional body explaining *why*:

```
time-service: publish outbox rows only after broker confirm

A crash between publish and marking the row sent can duplicate an event;
consumers deduplicate on event_id (see docs/event-contract.md).
```

## Responsibilities

Each member owns an identifiable part (for example: architecture and UML; Core + frontend; Time service and outbox;
Reporting/Notifications and RabbitMQ; deployment, tests and measurements). Record the split in the report and keep
`docs/git-contributions.md` up to date (`python scripts/git-contributions.py`). If one person commits under several
names, add a `.mailmap` file so the statistics merge them.

## Before opening a pull request

```bash
for m in core-service time-service gateway reporting notifications; do (cd $m && go vet ./... && go test ./...); done
cd frontend && npm run lint && npm run build
docker compose config --quiet
```

## Before the final submission

```bash
python scripts/git-contributions.py      # history summary per author
python scripts/check-deliverables.py     # brief's deliverables checklist
```

The group leader submits the repository link on Classroom and checks that the repository is accessible.
