#!/usr/bin/env bash
# Show diffs from all preserved worktrees after a dry run

WORKTREES_DIR="$(cd "$(dirname "$0")/../data/worktrees" 2>/dev/null && pwd)"

if [ ! -d "$WORKTREES_DIR" ]; then
  echo "No worktrees directory found at data/worktrees/"
  exit 1
fi

found=0

for repo_dir in "$WORKTREES_DIR"/*/; do
  repo_name=$(basename "$repo_dir")
  for wt_dir in "$repo_dir"fix-*/; do
    [ -d "$wt_dir" ] || continue
    found=1
    issue_id=$(basename "$wt_dir" | sed 's/^fix-//')
    diff=$(git -C "$wt_dir" diff --stat 2>/dev/null)

    if [ -z "$diff" ]; then
      echo "=== [$issue_id] $repo_name: no changes ==="
      echo ""
      continue
    fi

    echo "=== [$issue_id] $repo_name ==="
    echo "$diff"
    echo ""
    git -C "$wt_dir" diff
    echo ""
  done
done

if [ "$found" -eq 0 ]; then
  echo "No worktrees found. Run a dry run first:"
  echo "  DRY_RUN=true IGNORE_DB=true ONCE=true pnpm start"
fi
