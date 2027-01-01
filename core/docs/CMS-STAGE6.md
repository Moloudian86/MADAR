# Stage 6 — School CMS

Stage 6 turns the admin panel into the school content management area.

## Content flow

MySQL → Prisma → Express API → React

News and events are no longer maintained as separate frontend data. Public pages, the home page, and student/parent panels read the same API/database records.

## Permissions

Added application permissions (stored in the existing `users.permissions` JSON field):

- `MANAGE_NEWS`
- `MANAGE_EVENTS`

No Prisma schema change or migration was needed.

## News

Admins/staff with `MANAGE_NEWS` can list, create, edit, publish/draft, and delete news. Public APIs only return published news whose publication date has arrived.

## Events

Admins/staff with `MANAGE_EVENTS` can create, edit, and delete events. Public and panel pages read events from the existing Event table/API.

## Staff / teachers

The public `/teachers` API now combines active Teacher profiles and active STAFF accounts while returning only public-safe fields. Teacher profiles can be edited from the admin staff page, including visibility, subject, degree, experience, bio, image and display order.

Sensitive account fields such as `passwordHash` and `permissions` are never returned by the public staff API.
