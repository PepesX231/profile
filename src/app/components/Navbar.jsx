"use client"
import React, { useEffect, useRef, useState } from "react";
import { HiOutlineBars3, HiOutlineXMark } from "react-icons/hi2";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NavLink } from "./NavLink";
import "./Navbar.css";
import Image from "next/image";
import { useUnifiedAuth } from "@/context/UnifiedAuthContext";

export default function Navbar({ variant = "", forceHidden = false }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const pathname = usePathname();
  const { loading: authLoading, member, discord, google, displayName, avatarUrl, coins, isAuthenticated } = useUnifiedAuth();
  const lastScrollY = useRef(0);
  const isActive = (path) => path === "/" ? pathname === "/" : pathname?.startsWith(path);
  const navClass = (path) => `nav-link-item${isActive(path) ? " nav-link-active" : ""}`;
  const profileHref = member ? "/profile/me" : (discord.username ? `/profile/${encodeURIComponent(discord.username)}` : "/profile");
  const profileInitial = String(displayName || "H").trim().charAt(0).toUpperCase() || "H";
  const formattedCoins = new Intl.NumberFormat("en-US").format(Math.max(0, Math.round(Number(coins) || 0)));

  useEffect(() => {
    const onScroll = () => {
      const currentY = window.scrollY || 0;
      const delta = currentY - lastScrollY.current;

      if (menuOpen || currentY < 16) {
        setHidden(false);
      } else if (delta > 8 && currentY > 64) {
        setHidden(true);
      } else if (delta < -6) {
        setHidden(false);
      }

      lastScrollY.current = currentY;
    };

    lastScrollY.current = window.scrollY || 0;
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [menuOpen]);

  return (
    <nav className={`navbar navbar--unified ${variant ? `navbar--${variant}` : ""} ${hidden || forceHidden ? "navbar-hidden" : ""}`}>
      <div className="navbar-inner">
        <Link href="/" className="navbar-logo" prefetch>
          <Image
            src="/assets/Hamster.webp"
            width={200}
            height={200}
            alt="Hamster Logo"
            className="hamster-logo"
            priority
          />
          <span className="navbar-brand-lockup" aria-hidden="true">
            <span>HAMSTER</span>
            <strong>HUB</strong>
          </span>
        </Link>

        <div className="nav-center">
          <NavLink href="/" className={navClass("/")} aria-current={isActive("/") ? "page" : undefined}>Home</NavLink>
          <NavLink href="/" className="nav-link-item" onClick={(e) => { const el = document.getElementById('success-story'); if (el) { e.preventDefault(); el.scrollIntoView({ behavior: 'smooth' }); } }}>Course</NavLink>
          <NavLink href="/activity" className={navClass("/activity")} aria-current={isActive("/activity") ? "page" : undefined}>Activity</NavLink>
        {/*<NavLink href="/profile" className={navClass("/profile")} aria-current={isActive("/profile") ? "page" : undefined}>Profile</NavLink>*/}
          <NavLink href="/about" className={navClass("/about")} aria-current={isActive("/about") ? "page" : undefined}>About</NavLink>
        </div>
    
        <div className="nav-right">

          {!authLoading && (
            isAuthenticated ? (
              <div className="nav-account-actions">
                <div className="nav-coin-balance" aria-label={`${formattedCoins} HamsterCoin`} title={`${formattedCoins} HamsterCoin`}>
                  <Image src="/godang/coin.webp" width={32} height={32} alt="" className="nav-coin-icon" />
                  <span className="nav-coin-value">{formattedCoins}</span>
                </div>
                <Link href={profileHref} className="nav-profile-avatar-link" aria-label={`เปิดโปรไฟล์ของ ${displayName || "สมาชิก"}`} title={displayName || "โปรไฟล์ของฉัน"}>
                  {avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={avatarUrl} alt="" className="nav-profile-avatar-image" />
                  ) : (
                    <span className="nav-profile-avatar-fallback" aria-hidden>{profileInitial}</span>
                  )}
                  <span className="nav-profile-presence" aria-hidden />
                </Link>
              </div>
            ) : (
              <button type="button" className="nav-login-btn" onClick={() => google.login()}>
                เข้าสู่ระบบ
              </button>
            )
          )}

          <NavLink href="/go" className="nav-showcase-btn" aria-label="เปิดหน้าโปรไฟล์น้องๆ">
            Project Showcase
          </NavLink>
          <button
            type="button"
            className="hamburger-button"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Toggle menu"
            aria-expanded={menuOpen}
            aria-controls="primary-mobile-menu"
          >
            {menuOpen ? <HiOutlineXMark /> : <HiOutlineBars3 />}
          </button>
        </div>
      </div>

      <div
        id="primary-mobile-menu"
        className={`mobile-menu ${menuOpen ? "mobile-menu-open" : ""}`}
        aria-label="Primary navigation"
      >
        <NavLink href="/" className="mobile-menu-item" onClick={() => setMenuOpen(false)}>Home</NavLink>
        <NavLink href="/" className="mobile-menu-item" onClick={(e) => { const el = document.getElementById('success-story'); if (el) { e.preventDefault(); el.scrollIntoView({ behavior: 'smooth' }); } setMenuOpen(false); }}>Course</NavLink>
        <NavLink href="/activity" className="mobile-menu-item" onClick={() => setMenuOpen(false)}>Activity</NavLink>
       {/* <NavLink href="/profile" className="mobile-menu-item" onClick={() => setMenuOpen(false)}>Profile</NavLink> */}
        <NavLink href="/about" className="mobile-menu-item" onClick={() => setMenuOpen(false)}>About</NavLink>
        <NavLink href="/go" className="mobile-menu-item mobile-menu-showcase" onClick={() => setMenuOpen(false)}>Project Showcase</NavLink>
      </div>
    </nav>
  );
}
