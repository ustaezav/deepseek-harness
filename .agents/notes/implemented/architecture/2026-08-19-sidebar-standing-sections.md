# Agent Note: Sidebar standing sections

Status: implemented

English | [中文](2026-08-19-sidebar-standing-sections.zh.md)

## Problem

The sidebar had no place for a second scrolling region. `sidebar.workspaces` is `kind: 'single'` and ui-workspace occupies it, `sidebar.footer.action` is a row of buttons at the foot, and the slot system fails at load rather than letting a package render into a hole nobody declared. A feature wanting standing content above the session list — pinned characters here, anything else later — had nowhere to put it.

## Decision

`ui-sidebar` declares `sidebar.sections`: a `kind: 'list'`, root-scope hole rendered between the New Session button and the browsing region.

**The hole is general, not roleplay-shaped.** Its owner share is the same `SidebarSectionOwnerProps` the browsing region already takes — the column's `wide` flag and an expand request — so an entry learns the column state and nothing else, and the shell learns nothing about what an entry holds. A hole carrying roleplay-specific owner props would be the version of this change that ages badly, and it would have to be widened by whoever needs the second section.

**Sections take their content's height; the browsing region keeps the flexible track.** A section is bounded to 40% of the column and scrolls inside itself, so a long list cannot push the session list out of the column. An empty list renders an empty container that `:empty` hides, so a deployment composing no section pays no height and no divider.

**Entries join the existing collapse sequence rather than defining their own.** `.railIn` covers the sections area alongside the upper controls, so a section's rail icons enter on the same 150ms fade and 49px translation as everything above them. A section that animated on its own timing would visibly desync from the controls it sits between during every collapse.

## Consequences

This is a contract change to a package the motivating feature does not own, landed in the same change as that feature rather than split into its own. The repo's default is to split them; the exception was taken deliberately for this deployment, and it is recorded here because a reader finding the slot later should know it arrived with its first consumer rather than ahead of one.

The shell's DOM gained one container, so the sidebar shell snapshots moved. That is a real change to what the column renders, not a refactor artefact.

`sidebar.sections` sits above `sidebar.workspaces`, which fixes the ordering between standing content and the session list for every future entry. Entries order among themselves; they cannot move below the browsing region without another hole.

## Alternatives considered

**Widening `sidebar.workspaces` to a list.** It is the region ui-workspace fully owns, including its search and its dialogs; making it additive would mean every registrant's content interleaves with a browser that assumes it is alone in its track.

**Registering pinned characters into `sidebar.footer.action`.** That hole is a row of buttons beside Settings, sized for single controls. A scrolling list of characters in it would either overflow the foot or silently truncate.

**Declaring a roleplay-named hole.** Cheapest to write and the worst to live with: the next feature wanting sidebar content would either reuse a hole named for something else or add a second one beside it.
