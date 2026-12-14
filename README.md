# Dreamz OS

Internal operating system and CRM for Dreamz Power, Rohtak.

## Stack
- Next.js 14 (App Router) + TypeScript
- PostgreSQL 16 + Prisma ORM
- NextAuth (credentials) + server-side RBAC
- Vitest for automated tests

## Quick start (development)

### Prerequisites
- Node.js 20+
- Docker Desktop

### Setup
`ash
cp .env.example .env
docker compose up -d
npm install
npx prisma migrate dev --name init
npx prisma db seed
npm run dev
`

Open http://localhost:3000

### Default synthetic users (dev seed only)
- admin@dreamz.local / Password@123 (Super Admin)
- md@dreamz.local / Password@123 (MD)
- counsellor@dreamz.local / Password@123 (Counsellor)
- hr@dreamz.local / Password@123 (HR Manager)
- finance@dreamz.local / Password@123 (Finance)

## Scripts
- 
pm run dev - start dev server
- 
pm run build - production build
- 
pm run test - run tests
- 
pm run lint - lint
- 
pm run prisma:migrate - run migrations
- 
pm run prisma:seed - seed synthetic data

## Documentation
- [ARCHITECTURE.md](ARCHITECTURE.md)
- [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md)
- [DEVELOPMENT-STATUS.md](DEVELOPMENT-STATUS.md)
- [SECURITY.md](SECURITY.md)

## Important
- Uses synthetic development data only. Do not import real company data without authorization.
- Dora CRM migration adapter is a stub until exports/credentials are provided.
- Dreamz Infra Solutions module is configurable; service catalog/workflow must be verified with business.
