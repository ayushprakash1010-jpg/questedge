"use client";

import Link from "next/link";
import { useUser } from "@auth0/nextjs-auth0/client";
import { useProfile } from "@/hooks/use-profile";
import { Headset, LogOut, Menu } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useState, useRef, useEffect } from "react";

const IS_MOCK =
  process.env.NODE_ENV !== "production" &&
  process.env.NEXT_PUBLIC_USE_MOCK_DATA === "true";

interface SupportTopBarProps {
  mobileMenuOpen: boolean;
  onOpenMobileMenu: () => void;
}

export function SupportTopBar({ mobileMenuOpen, onOpenMobileMenu }: SupportTopBarProps) {
  const { user } = useUser();
  const { profile } = useProfile();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    }
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [menuOpen]);

  const displayName = IS_MOCK ? "Support Admin" : profile?.name || user?.name || "Support Admin";
  const displayPicture = IS_MOCK ? undefined : profile?.avatarUrl || user?.picture || undefined;

  const initials = displayName
    ? displayName
        .split(" ")
        .map((n: string) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2)
    : "?";

  return (
    <header className="flex h-16 items-center justify-between gap-3 border-b bg-card px-4 sm:px-6">
      {/* Phones and tablets: the sidebar is a menu there */}
      <div className="flex min-w-0 items-center gap-3 lg:hidden">
        <button
          type="button"
          onClick={() => {
            setMenuOpen(false);
            onOpenMobileMenu();
          }}
          aria-label="Open navigation menu"
          aria-expanded={mobileMenuOpen}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Menu className="h-4 w-4" />
        </button>
        <Link href="/" className="flex min-w-0 items-center gap-2">
          <Headset className="h-5 w-5 shrink-0 text-primary" />
          <span className="truncate font-bold">QuestEdge Admin</span>
        </Link>
      </div>

      {/* ml-auto keeps it on the right on wide screens, where it is the only item */}
      <div className="relative ml-auto shrink-0" ref={menuRef}>
        <button
          ref={menuButtonRef}
          type="button"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-label={`Account menu: ${displayName}`}
          aria-expanded={menuOpen}
          className="flex items-center gap-2"
        >
          <Avatar className="h-8 w-8">
            <AvatarImage src={displayPicture} />
            <AvatarFallback className="text-xs">{initials}</AvatarFallback>
          </Avatar>
          <span className="text-sm font-medium hidden md:inline">
            {displayName}
          </span>
        </button>

        {menuOpen && (
          <div className="absolute right-0 top-full mt-2 w-48 rounded-md border bg-card py-1 shadow-lg z-50">
            <a
              href={IS_MOCK ? "/" : "/auth/logout"}
              className="flex items-center gap-2 px-4 py-2 text-sm text-destructive hover:bg-accent"
            >
              <LogOut className="h-4 w-4" /> {IS_MOCK ? "Mock Mode" : "Logout"}
            </a>
          </div>
        )}
      </div>
    </header>
  );
}
