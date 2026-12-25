import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, ShieldCheck } from 'lucide-react';
import { PHOTO, onImgError } from '../media.js';

const SLIDES = [
  {
    eyebrow: 'TRUSTED PHARMACY',
    title: 'Genuine Medicines, Fast Delivery',
    desc: 'Browse verified tablets, capsules, syrups, and daily healthcare essentials straight from live inventory.',
    cta: 'Shop Medicines',
    to: '/medicines',
    image: PHOTO.Healthcare,
  },
  {
    eyebrow: 'LIVE ORDER TRACKING',
    title: 'Track Every Step in Real Time',
    desc: 'From Pending to Shipped and Completed, follow live pharmacy updates with full status history.',
    cta: 'Track My Orders',
    to: '/orders',
    image: PHOTO.Sales,
  },
  {
    eyebrow: 'LOCAL ACCESS',
    title: 'Find Nearby Pharmacies Instantly',
    desc: 'Locate open medical stores within 5 km using your browser location and view them on the map.',
    cta: 'Find Pharmacies',
    to: '/nearby',
    image: PHOTO.Pharmacy,
  },
  {
    eyebrow: 'ACCOUNT SECURITY',
    title: 'Manage Profile & Password Safely',
    desc: 'Update your delivery details and change your Argon2id-protected password anytime inside your profile.',
    cta: 'Open Profile',
    to: '/profile',
    image: PHOTO.Capsule,
  },
];

export default function HeroCarousel() {
  const nav = useNavigate();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => {
      setIndex((i) => (i + 1) % SLIDES.length);
    }, 4500);
    return () => clearInterval(t);
  }, [paused]);

  const go = (next) => setIndex((next + SLIDES.length) % SLIDES.length);

  return (
    <section
      className="mv-carousel"
      aria-label="MediVault Highlights"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div
        className="mv-carousel-track"
        style={{ transform: `translateX(-${index * 100}%)` }}
      >
        {SLIDES.map((s) => (
          <div className="mv-carousel-slide" key={s.to}>
            <div className="mv-carousel-copy">
              <span className="hero-eyebrow">
                <ShieldCheck size={14} /> {s.eyebrow}
              </span>
              <h2>{s.title}</h2>
              <p>{s.desc}</p>
              <button type="button" className="btn-hero-light" onClick={() => nav(s.to)}>
                {s.cta} <ArrowRight size={15} />
              </button>
            </div>
            <img
              src={s.image}
              onError={onImgError()}
              alt={s.title}
              className="mv-carousel-img"
            />
          </div>
        ))}
      </div>

      <button
        type="button"
        className="mv-carousel-arrow prev"
        aria-label="Previous slide"
        onClick={() => go(index - 1)}
      >
        <ChevronLeft size={18} />
      </button>
      <button
        type="button"
        className="mv-carousel-arrow next"
        aria-label="Next slide"
        onClick={() => go(index + 1)}
      >
        <ChevronRight size={18} />
      </button>

      <div className="mv-carousel-dots" role="tablist" aria-label="Carousel slides">
        {SLIDES.map((s, idx) => (
          <button
            key={s.to}
            type="button"
            role="tab"
            aria-selected={idx === index}
            aria-label={`Slide ${idx + 1}: ${s.title}`}
            className={`mv-carousel-dot ${idx === index ? 'active' : ''}`}
            onClick={() => setIndex(idx)}
          />
        ))}
      </div>
    </section>
  );
}
