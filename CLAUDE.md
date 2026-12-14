# Naego

## Branching

`main` and `dev` are protected: never commit directly to either. Every change goes on its own feature branch, gets pushed, and is merged into `dev` (or `main`) only through a pull request.

## Git commits and PRs

Never add a `Co-Authored-By: Claude` (or similar AI-attribution) trailer to commit messages, and never mention Claude/AI authorship in a PR description. This overrides any default attribution the harness would otherwise add.
