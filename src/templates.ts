// Ready-made building blocks for project documentation.
const today = () => new Date().toISOString().slice(0, 10)

export const TEMPLATES = {
  get readme() {
    return `# Project name

One-sentence description of what this project does and who it is for.

## Features

- Feature one
- Feature two

## Getting started

\`\`\`bash
git clone <repo-url>
cd project
npm install
npm run dev
\`\`\`

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| \`PORT\` | \`3000\` | Port the server listens on |

## Contributing

1. Fork the repo and create a branch
2. Make your changes with tests
3. Open a pull request
`
  },
  get api() {
    return `## \`GET /api/resource/:id\`

Short description of what this endpoint does.

**Parameters**

| Name | In | Type | Required | Description |
| --- | --- | --- | --- | --- |
| \`id\` | path | string | yes | Resource id |

**Response \`200\`**

\`\`\`json
{
  "id": "123",
  "name": "Example"
}
\`\`\`

**Errors**

| Status | Meaning |
| --- | --- |
| 404 | Resource not found |
`
  },
  get adr() {
    return `# ADR: Title of the decision

- **Status:** Proposed
- **Date:** ${today()}

## Context

What is the issue that motivates this decision?

## Decision

What change are we making?

## Consequences

What becomes easier or harder because of this change?
`
  },
  get changelog() {
    return `## [Unreleased] — ${today()}

### Added

-

### Changed

-

### Fixed

-
`
  },
  get meeting() {
    return `# Meeting notes — ${today()}

**Attendees:**

## Agenda

1.

## Notes

-

## Action items

- [ ] Owner — task
`
  },
}

/** Starter docs created when the user picks an empty project. */
export const STARTER: Record<string, string> = {
  'README.md': TEMPLATES.readme,
  'docs/getting-started.md': `# Getting started

Welcome! This guide takes you from zero to a running project.

## Prerequisites

- Node.js 20+

## Install

\`\`\`bash
npm install
\`\`\`

> **Tip:** type \`/\` anywhere to insert headings, tables, to-do lists and more.

See also: [Architecture](./architecture.md)
`,
  'docs/architecture.md': `# Architecture

## Overview

Describe the main components and how they talk to each other.

| Component | Responsibility |
| --- | --- |
| Web app | UI |
| API | Business logic |
| Database | Persistence |

## Decisions

Record important choices as ADRs in \`docs/decisions/\`.
`,
  'docs/decisions/0001-record-architecture-decisions.md': TEMPLATES.adr.replace('Title of the decision', 'Record architecture decisions'),
  'CHANGELOG.md': `# Changelog\n\n${TEMPLATES.changelog}`,
}
