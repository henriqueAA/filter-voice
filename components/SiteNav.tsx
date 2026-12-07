"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Filtros em voz" },
  { href: "/ecg", label: "Filtro em ECG" },
];

export default function SiteNav() {
  const path = usePathname().replace(/\/$/, "") || "/";
  return (
    <nav className="site-nav" aria-label="Páginas">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} aria-current={path === l.href ? "page" : undefined}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
