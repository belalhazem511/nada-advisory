> **Current architecture:** The integrated application is in `web/` and uses the Next.js App Router. `web/src/app` owns routes and API handlers; `web/src/features` owns page sections and feature UI; `web/src/shared` owns reusable components, contexts, types and utilities; `web/src/services` contains browser API clients; `web/lib` contains server-side storage, authentication, integrations and SQL code. JSON is available for local development, SQL Server for persistent records, and Cloudinary for new image uploads. See [`web/README.md`](../web/README.md) for the current source map and configuration. The proposal below is a historical design draft, not the running architecture.

# Nada Advisory Website Architecture

## Historical project proposal (superseded in parts)
Complete luxury art advisory website built as a digital exhibition catalogue. Combines editorial design with functional content management.

## Technology Stack
- **Framework**: Next.js 14 (App Router) with TypeScript
- **Styling**: Tailwind CSS with custom design tokens
- **Motion**: Framer Motion for sophisticated animations
- **Database**: PostgreSQL via Supabase (managed authentication + storage)
- **Email**: SMTP mailbox on the site's domain, sent with nodemailer
- **Deployment**: Vercel (recommended) or any Node.js hosting
- **Content Management**: Custom admin dashboard with secure authentication

## Project Structure
```
nada-advisory/
├── app/                    # Next.js App Router
│   ├── (public)/          # Public routes
│   │   ├── about/
│   │   ├── services/
│   │   ├── art-perspectives/
│   │   ├── private-gallery-tours/
│   │   ├── contact/
│   │   └── privacy/
│   ├── admin/             # Admin routes (protected)
│   └── api/               # API routes
├── components/            # Reusable UI components
│   ├── layout/           # Layout components
│   ├── ui/               # Primitive UI components
│   └── sections/         # Page section components
├── lib/                  # Shared utilities
│   ├── db/              # Database client and queries
│   ├── email/           # Email sending
│   ├── auth/            # Authentication utilities
│   └── validations/     # Form validations
├── types/               # TypeScript definitions
├── public/              # Static assets
│   ├── images/          # Optimized images
│   └── fonts/           # Web fonts
├── docs/                # Documentation
└── migrations/          # Database migrations
```

## Design System
### Color Palette
- **Paper**: `#F8F6F1`
- **White**: `#FFFFFF`
- **Ink**: `#20211F`
- **Muted text**: `#64635E`
- **Accent**: `#766044` (restrained bronze)
- **Divider**: `#DCD8D0`

### Typography
- **Display font**: Cormorant Garamond (serif)
- **UI/body font**: Inter (sans-serif)
- **Scale**: Modular scale based on 1.25 ratio

### Spacing
- Base unit: 4px
- Scale: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128, 160, 192, 256

## Database Schema

### Core Entities
```sql
-- Admin users (via Supabase Auth integration)
CREATE TABLE admin_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Content sections for editable page text
CREATE TABLE content_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT UNIQUE NOT NULL,
  content TEXT NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_by UUID REFERENCES admin_users(id)
);

-- Services
CREATE TABLE services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  image_url TEXT,
  sort_order INTEGER DEFAULT 0,
  is_published BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Media assets
CREATE TABLE media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  alt_text TEXT,
  caption TEXT,
  credit TEXT,
  uploaded_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  uploaded_by UUID REFERENCES admin_users(id)
);

-- Artistic perspectives/categories
CREATE TABLE artistic_perspectives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  image_url TEXT,
  sort_order INTEGER DEFAULT 0,
  is_published BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Editorial entries (optional)
CREATE TABLE editorial_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  excerpt TEXT,
  image_url TEXT,
  perspective_id UUID REFERENCES artistic_perspectives(id),
  is_published BOOLEAN DEFAULT FALSE,
  published_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Testimonials/reviews
CREATE TABLE testimonials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name TEXT NOT NULL,
  email TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  submitted_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  approved_at TIMESTAMP WITH TIME ZONE,
  approved_by UUID REFERENCES admin_users(id),
  edited_content TEXT
);

-- Enquiries
CREATE TABLE enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  topic TEXT,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'resolved')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Tour requests
CREATE TABLE tour_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  preferred_date DATE NOT NULL,
  preferred_time TEXT,
  notes TEXT,
  party_size INTEGER,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'confirmed', 'declined', 'cancelled')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Site settings
CREATE TABLE site_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT UNIQUE NOT NULL,
  value JSONB NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

## Authentication & Authorization
- **Admin routes**: Protected with Supabase session authentication
- **API routes**: Validate session for write operations
- **Public routes**: No authentication required
- **Form submissions**: Rate-limited with honeypot protection

## Email Integration
- **Provider**: SMTP credentials from the environment (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`), delivering to `NOTIFY_TO` with the visitor as Reply-To
- **Templates**: Enquiry receipt, tour request receipt, admin notifications
- **Failure handling**: Log failures, allow retry, never fake success

## Performance Considerations
- **Images**: Next.js Image component with responsive sizes
- **Fonts**: Local hosting with subset optimization
- **Code splitting**: Automatic via App Router
- **Caching**: Static pages with ISR where appropriate
- **Bundle size**: Tree-shaking, dynamic imports for heavy components

## Security Measures
- **Input validation**: Zod schemas on all forms
- **SQL injection**: Parameterized queries via Supabase
- **XSS**: Sanitize user content, CSP headers
- **CSRF**: SameSite cookies, state tokens for forms
- **Rate limiting**: API route protection
- **Secrets**: Environment variables only

## Development Workflow
1. Local development with Supabase local
2. Database migrations with version control
3. Type-safe API layer
4. End-to-end testing with Playwright
5. Visual regression testing
