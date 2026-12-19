# ScholarMarket

[![Frontend CI](https://github.com/ScholarMarket/scholarmarket/actions/workflows/frontend.yml/badge.svg?branch=main)](https://github.com/ScholarMarket/scholarmarket/actions/workflows/frontend.yml)
[![Contracts CI](https://github.com/ScholarMarket/scholarmarket/actions/workflows/contracts.yml/badge.svg?branch=main)](https://github.com/ScholarMarket/scholarmarket/actions/workflows/contracts.yml)
[![Backend CI](https://github.com/ScholarMarket/scholarmarket/actions/workflows/backend.yml/badge.svg?branch=main)](https://github.com/ScholarMarket/scholarmarket/actions/workflows/backend.yml)
[![Test Suite](https://github.com/ScholarMarket/scholarmarket/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/ScholarMarket/scholarmarket/actions/workflows/tests.yml)
[![Security Guardrails](https://github.com/ScholarMarket/scholarmarket/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/ScholarMarket/scholarmarket/actions/workflows/security.yml)
[![codecov](https://codecov.io/gh/ScholarMarket/scholarmarket/graph/badge.svg?branch=main)](https://codecov.io/gh/ScholarMarket/scholarmarket)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D20.0.0-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Stellar Network](https://img.shields.io/badge/stellar-testnet%20%7C%20mainnet-08B5E5?logo=stellar&logoColor=white)](https://stellar.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

ScholarMarket is an educational content marketplace that helps educators, students, and creators publish, license, sell, and manage access to learning materials.

The project combines a modern Next.js application with off-chain file storage, searchable marketplace data, and a planned Stellar/Soroban payment and entitlement layer for low-cost educational content transactions.

## Overview

Many educational resources are shared through informal channels such as WhatsApp groups, Telegram communities, and manual file transfers. This makes it difficult for creators to earn fairly, buyers to verify ownership, and institutions to manage trusted access.

ScholarMarket provides a creator-first marketplace where learning materials can be uploaded, listed, discovered, purchased, and accessed securely.

## Core Features

- Creator profiles connected to wallet-based onboarding
- Educational material upload flow with thumbnail support
- IPFS-backed file and metadata storage through Pinata
- MongoDB-backed catalog and profile persistence
- Marketplace discovery and material detail pages
- Usage-rights and pricing metadata for each resource
- Planned Stellar-native checkout with XLM or supported Stellar assets
- Planned Soroban-based entitlement checks for protected downloads

## How It Works

1. A creator creates a profile and connects a wallet.
2. The creator uploads a learning material and optional cover image.
3. The file and metadata are pinned to IPFS.
4. The listing is stored in MongoDB and displayed in the marketplace.
5. A buyer discovers the resource and completes the checkout flow.
6. The app verifies access rights before allowing protected downloads.

## Tech Stack

### Current Stack

- Next.js 16
- React 19
- Tailwind CSS 4
- MongoDB
- Pinata/IPFS
- Nodemailer

### Stellar Additions

- Soroban smart contracts written in Rust
- Stellar SDK and RPC/Horizon clients
- Stellar wallet integration
- XLM and Stellar-based stable asset payments
- On-chain purchase entitlement records

## Architecture

```text
Creator / Buyer
      |
      v
Next.js Frontend
      |
      v
Next.js API Routes
      |---------------------> MongoDB
      |---------------------> Pinata / IPFS
      |---------------------> Email Service
      |
      v
Stellar Layer
      |
      v
Soroban Contracts + Stellar RPC/Horizon
```

### Current Repository State

- Frontend: Next.js App Router, React, Tailwind CSS
- Backend: Next.js route handlers for uploads, profiles, and catalog operations
- Storage: MongoDB for profiles and marketplace metadata
- File persistence: IPFS pinning through Pinata
- Wallet prototype: Stellar wallet integration

## Getting Started

### Prerequisites

- Node.js 20+
- npm 10+ or pnpm
- MongoDB 7+ or Docker
- Pinata credentials for file uploads
- Wallet credentials for testing wallet-based flows

### Installation

```bash
git clone https://github.com/ScholarMarket/scholarmarket.git
cd scholarmarket
npm install
cp .env.example .env.local
```

Start MongoDB locally with Docker:

```bash
docker compose up -d mongodb
```

Start the development server:

```bash
npm run dev
```

Open the app at:

```text
http://localhost:3000
```

## Environment Variables

Use `.env.example` as the main reference for local configuration.

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `MONGODB_DB` | No | MongoDB database name. Defaults to `scholarmarket` |
| `JWT_SECRET` | Yes | Signs session cookies for authenticated routes |
| `NEXT_PUBLIC_APP_URL` | Yes | Public app URL used in links and emails |
| `PINATA_JWT` | Yes | Pinata authentication for uploads |
| `NEXT_PUBLIC_GATEWAY_URL` | Yes | Gateway URL for pinned content |
| `EMAIL_USER` / `EMAIL_PASS` | Optional | Simple email transport configuration |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | Optional | SMTP email configuration |
| `EMAIL_FROM` | Optional | Custom sender address |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | Optional | Enables current wallet prototype |
| `NEXT_PUBLIC_STELLAR_NETWORK` | Planned | Target Stellar network |
| `NEXT_PUBLIC_STELLAR_RPC_URL` | Planned | Stellar/Soroban RPC endpoint |
| `NEXT_PUBLIC_HORIZON_URL` | Planned | Horizon endpoint for account and event indexing |
| `NEXT_PUBLIC_SOROBAN_CONTRACT_ID` | Planned | Contract ID for entitlement and payment logic |
| `NEXT_PUBLIC_ACCEPTED_ASSET` | Planned | Default accepted asset such as `XLM` or `USDC` |

## Available Scripts

```bash
npm run dev
npm run build
npm run start
npm run lint
npm test
npm run test:contracts
npm run test:backend
npm run audit:deps
npm run scan:secrets
```

## Testing

Run the full test suite:

```bash
npm test
```

Run backend tests:

```bash
npm run test:backend
```

## Documentation

- [Architecture](docs/architecture.md)
- [Smart Contracts](docs/smart-contracts.md)
- [Project Workflows](docs/project-workflows.md)
- [User Flows](docs/user-flows.md)
- [Environment Setup](docs/environment-setup.md)
- [Contribution Guide](docs/contributing.md)
- [Backend Contracts](docs/backend-contracts.md)

## Deployment Notes

- Production deployments must use real values for required secrets.
- Placeholder secrets should not be used in preview or production environments.
- Required production values include `JWT_SECRET`, `MONGODB_URI`, `PINATA_JWT`, `NEXT_PUBLIC_APP_URL`, and `NEXT_PUBLIC_GATEWAY_URL`.
- Once Stellar features are enabled, production must also include valid Stellar RPC, Horizon, and contract configuration.

## Roadmap

### Completed Milestones

- **Stellar/Soroban Migration**: Successfully transitioned to a native Stellar/Soroban blockchain architecture.
- **Smart Contracts**: Implemented and tested Rust-based Soroban contracts:
  - `material-registry` for secure registration of educational assets on-chain.
  - `purchase-manager` for handling purchasing state and entitlements.
- **Wallet Integration**: Completed Stellar wallet support via Freighter.
- **Entitlement Gating**: Integrated on-chain download gating that verifies content ownership before accessing IPFS-pinned resources.

### Future Improvements

- **Educator and Institution Verification**: Verified profiles for schools, colleges, and recognized educators.
- **Bulk Licensing**: Subscriptions and multi-seat licensing models for schools and learning communities.
- **Scholarship Credits**: Institution-issued access vouchers and learning incentives.
- **Advanced Creator Analytics**: Deeper dashboard reports for views, sales, and geographical metrics.
- **Mobile-First Optimization**: Ultra-lightweight purchase flows for low-bandwidth and mobile-only environments.

## Contributing

See the [Contribution Guide](docs/contributing.md) for the development workflow, documentation expectations, testing guidance, and pull request checklist.

Contributions are welcome. Please read the project contribution guide before opening a pull request.

Good areas to contribute include:

- Stellar wallet integration
- Soroban contract design
- Marketplace UI improvements
- Security reviews for access control and entitlement logic
- Documentation and developer experience improvements

## License

This project is licensed under the [MIT License](LICENSE).

## Maintainer

Maintained by [favouronyinye](https://github.com/favouronyinye).
