package backend

import (
	"context"
	"errors"

	"github.com/Altumptic/Iskro/internal/gitutil"
	"github.com/Altumptic/Iskro/internal/proto"
)

// ErrNoChange is returned for the diff of a file that did not change.
var ErrNoChange = errors.New("this file has no changes")

// GitChanges lists the project's files that differ from the last commit.
func (b *Backend) GitChanges(ctx context.Context, workspaceID, dir string) (proto.GitChanges, error) {
	out := proto.GitChanges{Files: []proto.GitChange{}}
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return out, err
	}
	dir, err = folderOf(ws, dir)
	if err != nil {
		return out, err
	}
	changes, err := gitutil.Changes(ctx, dir)
	if errors.Is(err, gitutil.ErrNoRepository) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	out.Repository = true
	out.Branch = gitutil.CurrentBranch(dir)
	for _, c := range changes {
		out.Files = append(out.Files, proto.GitChange{
			Path: c.Path, OldPath: c.Old, Status: c.Status,
			Added: c.Added, Removed: c.Removed, Binary: c.Binary,
		})
	}
	return out, nil
}

// GitDiff returns the diff of one of the files GitChanges lists.
func (b *Backend) GitDiff(ctx context.Context, workspaceID, dir, path string) (proto.GitDiff, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return proto.GitDiff{}, err
	}
	dir, err = folderOf(ws, dir)
	if err != nil {
		return proto.GitDiff{}, err
	}
	changes, err := gitutil.Changes(ctx, dir)
	if err != nil {
		return proto.GitDiff{}, err
	}
	for _, c := range changes {
		if c.Path != path {
			continue
		}
		diff, truncated, err := gitutil.Diff(ctx, dir, c)
		return proto.GitDiff{Path: path, Diff: diff, Truncated: truncated}, err
	}
	return proto.GitDiff{}, ErrNoChange
}
