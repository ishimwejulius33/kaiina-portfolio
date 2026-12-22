import { useCallback, useEffect, useRef, useState } from "react";
import AdminPanel from "./MongoAdminPanel";
import { apiRequest } from "./api";
import { defaultContactLinks, defaultWorkItems, getSafeUrl } from "./siteContent";
import type { ContactLink, WorkItem } from "./siteContent";

const services = [
  { number: "01", title: "VIDEO PRODUCTION", subtitle: "CONCEPT TO FINAL CUT" },
  { number: "02", title: "CINEMATOGRAPHY", subtitle: "VISUAL STORYTELLING" },
  { number: "03", title: "CREATIVE DIRECTION", subtitle: "CONCEPT TO FINAL FRAME" },
];

const sRGBToLinear = new Float32Array(256);
for (let value = 0; value < sRGBToLinear.length; value += 1) {
  const channel = value / 255;
  sRGBToLinear[value] =
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

const linearToSRGB = new Uint8ClampedArray(65536);
for (let value = 0; value < linearToSRGB.length; value += 1) {
  const channel = value / 65535;
  const encoded = channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;
  linearToSRGB[value] = encoded * 255;
}

function drawTintedCrownFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
) {
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth) return;

  const width = Math.min(video.videoWidth, 900);
  const height = Math.round((width * video.videoHeight) / video.videoWidth);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  context.drawImage(video, 0, 0, width, height);
  const frame = context.getImageData(0, 0, width, height);
  const pixels = frame.data;
  for (let index = 0; index < pixels.length; index += 4) {
    const red = sRGBToLinear[pixels[index]];
    const green = sRGBToLinear[pixels[index + 1]];
    const blue = sRGBToLinear[pixels[index + 2]];
    pixels[index] = linearToSRGB[
      Math.round(Math.max(0, Math.min(1, 0.56 * red + 0.16 * green + 0.08 * blue + 0.04)) * 65535)
    ];
    pixels[index + 1] = linearToSRGB[
      Math.round(Math.max(0, Math.min(1, 0.52 * red + 0.22 * green + 0.13 * blue + 0.04)) * 65535)
    ];
    pixels[index + 2] = linearToSRGB[
      Math.round(Math.max(0, Math.min(1, 0.43 * red + 0.2 * green + 0.28 * blue + 0.05)) * 65535)
    ];
    pixels[index + 3] = Math.max(
      0,
      Math.min(255, (2.8 * red + 2.8 * green + 2.8 * blue - 0.1) * 255),
    );
  }
  context.putImageData(frame, 0, 0);
}

function App() {
  const [workItems, setWorkItems] = useState<WorkItem[]>(defaultWorkItems);
  const [contactLinks, setContactLinks] = useState<ContactLink[]>(defaultContactLinks);
  const [contentError, setContentError] = useState("");
  const [adminOpen, setAdminOpen] = useState(false);
  const workMarqueeRef = useRef<HTMLDivElement>(null);
  const crownVideoRef = useRef<HTMLVideoElement>(null);
  const crownCanvasRef = useRef<HTMLCanvasElement>(null);
  const [useCanvasCrown, setUseCanvasCrown] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof window.CSS?.supports === "function" &&
      window.CSS.supports("(-webkit-touch-callout: none)"),
  );

  useEffect(() => {
    const video = crownVideoRef.current;
    if (!video) return;

    const canvas = crownCanvasRef.current;
    const context = useCanvasCrown
      ? canvas?.getContext("2d", { willReadFrequently: true })
      : null;
    if (useCanvasCrown && (!canvas || !context)) {
      console.error("Could not initialize the iOS crown video renderer.");
      setUseCanvasCrown(false);
      return;
    }

    let animationFrame = 0;
    let videoFrameRequest = 0;
    let rendering = false;
    let lastFrameTime = -1;
    const renderFrame = () => {
      if (!context || !canvas) return;
      if (video.currentTime !== lastFrameTime) {
        drawTintedCrownFrame(video, canvas, context);
        lastFrameTime = video.currentTime;
      }
      if (typeof video.requestVideoFrameCallback === "function") {
        videoFrameRequest = video.requestVideoFrameCallback(renderFrame);
      } else {
        animationFrame = window.requestAnimationFrame(renderFrame);
      }
    };
    const startRendering = () => {
      if (rendering || !useCanvasCrown) return;
      rendering = true;
      renderFrame();
    };
    const startPlayback = () => {
      if (!video.paused) {
        startRendering();
        return;
      }
      void video.play().then(startRendering).catch((playError: unknown) => {
        console.error("Could not start the hero crown video.", playError);
      });
    };
    const reportPlaybackError = () => {
      console.error("Could not load the hero crown video.", video.error);
    };

    video.addEventListener("canplay", startPlayback);
    video.addEventListener("error", reportPlaybackError);
    if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) startPlayback();

    return () => {
      video.removeEventListener("canplay", startPlayback);
      video.removeEventListener("error", reportPlaybackError);
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      if (videoFrameRequest && typeof video.cancelVideoFrameCallback === "function") {
        video.cancelVideoFrameCallback(videoFrameRequest);
      }
    };
  }, [useCanvasCrown]);

  const refreshContent = useCallback(async () => {
    try {
      const content = await apiRequest<{ works: WorkItem[]; contacts: ContactLink[] }>("content");
      setWorkItems(content.works);
      setContactLinks(content.contacts);
      setContentError("");
    } catch (loadError: unknown) {
      setContentError(
        `Could not load the latest portfolio content: ${
          loadError instanceof Error ? loadError.message : "Unexpected error."
        }`,
      );
    }
  }, []);

  useEffect(() => {
    void refreshContent();
  }, [refreshContent]);

  useEffect(() => {
    const marquee = workMarqueeRef.current;
    if (!marquee) return;

    const firstGroup = marquee.querySelector<HTMLElement>(".work-group");
    if (!firstGroup) return;

    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let animationFrame = 0;
    let previousTime = 0;
    let paused = false;
    let inViewport = true;
    let dragStartX = 0;
    let dragStartScroll = 0;
    let dragging = false;
    let pendingDrag = false;
    let suppressClick = false;
    let userScrollUntil = 0;
    let userInteracting = false;
    let interactionTimer = 0;

    const getLoopWidth = () => {
      const track = marquee.querySelector<HTMLElement>(".work-track");
      const gap = track ? parseFloat(getComputedStyle(track).columnGap) || 0 : 0;
      return firstGroup.getBoundingClientRect().width + gap;
    };

    const normalizeScroll = () => {
      const loopWidth = getLoopWidth();
      if (!loopWidth) return;
      if (marquee.scrollLeft >= loopWidth) marquee.scrollLeft %= loopWidth;
      else if (marquee.scrollLeft < 0) {
        marquee.scrollLeft = ((marquee.scrollLeft % loopWidth) + loopWidth) % loopWidth;
      }
    };

    const scheduleResume = (delay = 180) => {
      window.clearTimeout(interactionTimer);
      interactionTimer = window.setTimeout(() => {
        userInteracting = false;
        userScrollUntil = performance.now();
        normalizeScroll();
        if (!dragging) paused = false;
      }, delay);
    };

    const onScroll = () => {
      if (userInteracting) {
        if (Number.isFinite(userScrollUntil)) scheduleResume();
        return;
      }
      normalizeScroll();
    };

    const loop = (time: number) => {
      if (!prefersReducedMotion && !paused && inViewport && !document.hidden && time >= userScrollUntil) {
        if (previousTime) {
          const elapsed = Math.min(time - previousTime, 32);
          marquee.scrollLeft += elapsed * 0.035;
          normalizeScroll();
        }
        previousTime = time;
      } else {
        previousTime = 0;
      }
      if (!prefersReducedMotion) animationFrame = window.requestAnimationFrame(loop);
    };

    const pause = () => { paused = true; };
    const resume = () => { if (!dragging) paused = false; };
    const onVisibilityChange = (entries: IntersectionObserverEntry[]) => {
      inViewport = entries[0]?.isIntersecting ?? true;
    };
    const viewportObserver =
      "IntersectionObserver" in window
        ? new IntersectionObserver(onVisibilityChange, { threshold: 0.12 })
        : null;
    viewportObserver?.observe(marquee);

    const onPointerDown = (event: PointerEvent) => {
      if ((event.target as HTMLElement).closest("button")) return;
      paused = true;
      userInteracting = true;
      window.clearTimeout(interactionTimer);
      userScrollUntil = Number.POSITIVE_INFINITY;
      if (event.pointerType !== "mouse") return;

      pendingDrag = true;
      dragging = false;
      dragStartX = event.clientX;
      dragStartScroll = marquee.scrollLeft;
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!pendingDrag || event.pointerType !== "mouse") return;
      const distance = event.clientX - dragStartX;
      if (!dragging && Math.abs(distance) < 5) return;
      if (!dragging) {
        dragging = true;
        marquee.classList.add("is-dragging");
      }
      const nextScroll = dragStartScroll - distance;
      const loopWidth = getLoopWidth();
      if (loopWidth) marquee.scrollLeft = ((nextScroll % loopWidth) + loopWidth) % loopWidth;
    };
    const finishPointer = (event: PointerEvent, cancelled = false) => {
      if (!userInteracting && !pendingDrag) return;
      if (event.pointerType === "mouse" && pendingDrag) {
        pendingDrag = false;
        if (dragging && !cancelled) suppressClick = true;
        dragging = false;
        marquee.classList.remove("is-dragging");
      }
      userScrollUntil = performance.now() + (cancelled ? 400 : 180);
      scheduleResume(cancelled ? 400 : 180);
    };
    const onPointerUp = (event: PointerEvent) => finishPointer(event);
    const onPointerCancel = (event: PointerEvent) => finishPointer(event, true);
    const onClick = (event: MouseEvent) => {
      if (!suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const onWheel = () => {
      paused = true;
      userInteracting = true;
      userScrollUntil = performance.now() + 180;
      scheduleResume();
    };

    marquee.addEventListener("mouseenter", pause);
    marquee.addEventListener("mouseleave", resume);
    marquee.addEventListener("focusin", pause);
    marquee.addEventListener("focusout", resume);
    marquee.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    marquee.addEventListener("click", onClick, true);
    marquee.addEventListener("scroll", onScroll, { passive: true });
    marquee.addEventListener("wheel", onWheel, { passive: true });
    if (!prefersReducedMotion) animationFrame = window.requestAnimationFrame(loop);

    return () => {
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      window.clearTimeout(interactionTimer);
      viewportObserver?.disconnect();
      marquee.removeEventListener("mouseenter", pause);
      marquee.removeEventListener("mouseleave", resume);
      marquee.removeEventListener("focusin", pause);
      marquee.removeEventListener("focusout", resume);
      marquee.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      marquee.removeEventListener("click", onClick, true);
      marquee.removeEventListener("scroll", onScroll);
      marquee.removeEventListener("wheel", onWheel);
    };
  }, [workItems]);

  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;

    const observedItems = new WeakSet<HTMLElement>();
    const observer = new IntersectionObserver(
      (entries, activeObserver) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            activeObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14 },
    );
    const marquee = document.querySelector<HTMLElement>(".work-marquee");
    const marqueeObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          entry.target.classList.toggle("is-offscreen", !entry.isIntersecting);
        });
      },
      { rootMargin: "100px 0px" },
    );
    if (marquee) {
      marquee.classList.add("is-offscreen");
      marqueeObserver.observe(marquee);
    }
    const observeItem = (item: HTMLElement) => {
      if (observedItems.has(item)) return;
      observedItems.add(item);
      observer.observe(item);
    };
    const observeAddedNode = (node: Node) => {
      if (node instanceof HTMLElement && node.matches(".scroll-reveal")) {
        observeItem(node);
      }
      if (node instanceof Element || node instanceof DocumentFragment) {
        node.querySelectorAll<HTMLElement>(".scroll-reveal").forEach(observeItem);
      }
    };
    const contentObserver = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => mutation.addedNodes.forEach(observeAddedNode));
    });

    document.documentElement.classList.add("has-scroll-reveal");
    document.querySelectorAll<HTMLElement>(".scroll-reveal").forEach(observeItem);
    contentObserver.observe(document.body, { childList: true, subtree: true });

    return () => {
      contentObserver.disconnect();
      observer.disconnect();
      marqueeObserver.disconnect();
      document.documentElement.classList.remove("has-scroll-reveal");
    };
  }, []);

  const renderWorkCard = (item: WorkItem, index: number, duplicate = false) => {
    const videoUrl = item.video_url ? getSafeUrl(item.video_url) : null;
    const style = ["production", "cinematography", "direction"][index % 3];
    const artwork = (
      <div className={`work-art work-art--${style}${item.image_url ? " work-art--photo" : ""}`} aria-hidden="true">
        {item.image_url && (
          <>
            <img className="work-art-image" src={item.image_url} alt="" loading="lazy" decoding="async" />
            <span className="work-art-photo-overlay" />
          </>
        )}
        <span className="work-art-number">{String(index + 1).padStart(2, "0")} / KAIINA</span>
        <strong>{item.title.split(/\s+/).slice(0, 3).map((line, lineIndex) => <span key={`${line}-${lineIndex}`}>{line}</span>)}</strong>
        <span className="work-art-mark">{videoUrl ? "WATCH" : "FEATURE"}</span>
      </div>
    );

    return (
      <article className={`work-card${duplicate ? "" : " scroll-reveal"}`} key={`${duplicate ? "duplicate" : "original"}-${item.id}`}>
        {videoUrl ? (
          <a
            className="work-video-link"
            href={videoUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={duplicate ? undefined : `Watch ${item.title}`}
            aria-hidden={duplicate ? "true" : undefined}
            tabIndex={duplicate ? -1 : undefined}
          >
            {artwork}
          </a>
        ) : artwork}
        <p className="work-category">{item.title}</p>
        <p className="work-description">{item.description}</p>
        {videoUrl && (
          <a
            className="work-video-cta"
            href={videoUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={duplicate ? undefined : `Watch ${item.title} on YouTube`}
            aria-hidden={duplicate ? "true" : undefined}
            tabIndex={duplicate ? -1 : undefined}
          >
            Watch on YouTube
          </a>
        )}
      </article>
    );
  };

  return (
    <main className="page-shell" id="home">
      <div className="portfolio-card">
        <header className="topbar">
          <a className="brand" href="#home" aria-label="Kaiina home">
            <span>KAIINA</span>
            <small>VIDEO DIRECTOR</small>
          </a>
          <nav className="main-nav" aria-label="Main navigation">
            <a href="#work">WORK</a>
            <a href="#about">ABOUT ME</a>
            <a href="#contact">CONTACT</a>
          </nav>
          <div className="availability">
            <span className="availability-dot" />
            AVAILABLE FOR PROJECTS
          </div>
        </header>

        <section className="hero" aria-label="Introduction">
          <div className="giant-title" aria-label="Portfolio">
            <span className="giant-title-fill" aria-hidden="true">PORTFOLIO</span>
            PORTFOLIO
          </div>

          <div className="intro">
            <p className="eyebrow"><span /> HELLO, I'M</p>
            <h1>KAIINA</h1>
            <p className="role">VIDEO DIRECTOR</p>
            <p className="specialties">
              Video Production <i /> Cinematography <i /> Creative Direction
            </p>
          </div>

          <svg className="hero-filters" aria-hidden="true" focusable="false">
            <filter
              id="crown-tint"
              x="-10%"
              y="-10%"
              width="120%"
              height="120%"
            >
              <feGaussianBlur in="SourceGraphic" stdDeviation="0.3" result="soft-crown" />
              <feColorMatrix
                in="soft-crown"
                type="matrix"
                values="0.56 0.16 0.08 0 0.04 0.52 0.22 0.13 0 0.04 0.43 0.20 0.28 0 0.05 2.8 2.8 2.8 0 -0.1"
              />
            </filter>
          </svg>
          <video
            className={`hero-crown${useCanvasCrown ? " hero-crown--source" : ""}`}
            ref={crownVideoRef}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            aria-hidden="true"
          >
            <source src="/crown.mp4" type="video/mp4" />
          </video>
          <canvas
            className={`hero-crown hero-crown--canvas${useCanvasCrown ? " is-active" : ""}`}
            ref={crownCanvasRef}
            aria-hidden="true"
          />

          <aside className="services" aria-label="Video production services">
            {services.map((service) => (
              <article className="service-card" key={service.number}>
                <span className="service-number">{service.number}</span>
                <div>
                  <h2>{service.title}</h2>
                  <p>{service.subtitle}</p>
                </div>
              </article>
            ))}
          </aside>
        </section>

        <footer className="bottom-line">
          <span>CINEMATIC STORIES. MADE WITH PURPOSE.</span>
          <span>KAIINA <b>© 2026</b></span>
        </footer>
      </div>

      <section className="portfolio-section work-section" id="work" aria-labelledby="work-title">
        <div className="section-heading scroll-reveal">
          <p className="section-kicker">SELECTED WORK</p>
          <h2 id="work-title">Stories made to move.</h2>
          <p>Explore the craft behind every frame, from the first concept to the final cut.</p>
        </div>

        {contentError && <p className="content-error" role="alert">{contentError}</p>}

        <div className="work-marquee" ref={workMarqueeRef} aria-label="Stories made to move">
          <div className="work-track">
            <div className="work-group">{workItems.map((item, index) => renderWorkCard(item, index))}</div>
            <div className="work-group" aria-hidden="true">
              {workItems.map((item, index) => renderWorkCard(item, index, true))}
            </div>
          </div>
        </div>
      </section>

      <section className="portfolio-section about-section" id="about" aria-labelledby="about-title">
        <div className="about-image scroll-reveal">
          <img
            src="/kaiina-about.jpeg"
            alt="Blue cinematic artwork with a silver star and the word Power"
            loading="lazy"
            decoding="async"
          />
          <span>CINEMATIC VISION</span>
        </div>
        <div className="about-copy scroll-reveal">
          <p className="section-kicker">ABOUT ME</p>
          <h2 id="about-title">I turn ideas into stories you can feel.</h2>
          <p>
            I’m Kaiina, a video director who loves bringing thoughtful ideas to life
            through moving images. From shaping the concept to guiding the final cut,
            I focus on clear storytelling, intentional visuals, and the small details
            that make a film stay with you.
          </p>
          <a className="text-link" href="#work">EXPLORE MY WORK <span aria-hidden="true">↗</span></a>
        </div>
      </section>

      <section className="contact-section scroll-reveal" id="contact" aria-labelledby="contact-title">
        <p className="section-kicker">AVAILABLE FOR PROJECTS</p>
        <h2 id="contact-title">Looking for a video director?</h2>
        <p>Let’s talk about your idea and make something worth watching.</p>
        <a className="contact-link" href="#home">BACK TO THE PORTFOLIO <span aria-hidden="true">↑</span></a>
      </section>

      <footer className="site-footer">
        <button
          className="footer-admin-link"
          type="button"
          onClick={() => setAdminOpen(true)}
          aria-label="Open admin panel"
          aria-haspopup="dialog"
        >
          KAIINA <span>VIDEO DIRECTOR</span>
        </button>
        <nav className="footer-contacts" aria-label="Social and contact links">
          {contactLinks.map((contact) => {
            const href = getSafeUrl(contact.url, true);
            if (!href) return null;
            const contactUrl = new URL(href);
            const isWhatsApp =
              contact.platform.toLowerCase().includes("whatsapp") ||
              contactUrl.hostname === "wa.me" ||
              contactUrl.hostname === "whatsapp.com" ||
              contactUrl.hostname.endsWith(".whatsapp.com");
            if (isWhatsApp || contactUrl.protocol === "tel:") return null;
            const opensNewTab = href.startsWith("http://") || href.startsWith("https://");
            const isInstagram =
              contact.platform.trim().toLowerCase() === "instagram" || href.includes("instagram.com");
            const linkText = href.startsWith("tel:") ? href.slice(4) : contact.platform;
            return (
              <a
                href={href}
                key={contact.id}
                className={isInstagram ? "footer-social-link" : undefined}
                aria-label={isInstagram ? `Instagram: ${contact.label}` : contact.label}
                target={opensNewTab ? "_blank" : undefined}
                rel={opensNewTab ? "noreferrer" : undefined}
              >
                {isInstagram ? (
                  <svg className="footer-social-icon footer-instagram-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="18" rx="5" />
                    <circle cx="12" cy="12" r="4" />
                    <circle className="footer-instagram-dot" cx="17.5" cy="6.5" r="1" />
                  </svg>
                ) : linkText}
              </a>
            );
          })}
          <a
            className="footer-social-link"
            href="https://www.youtube.com/@director.kaiina"
            aria-label="Visit Kaiina on YouTube"
            target="_blank"
            rel="noopener noreferrer"
          >
            <svg className="footer-social-icon footer-youtube-icon" viewBox="0 0 24 17" aria-hidden="true">
              <path d="M23.5 2.7a3 3 0 0 0-2.1-2.1C19.5 0 12 0 12 0S4.5 0 2.6.6A3 3 0 0 0 .5 2.7 31 31 0 0 0 0 8.5a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1C4.5 17 12 17 12 17s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-5.8 31 31 0 0 0-.5-5.8Z" />
              <path className="footer-youtube-play" d="m9.6 12.1 6.2-3.6-6.2-3.6v7.2Z" />
            </svg>
          </a>
          <a
            className="footer-email"
            href="mailto:manzikainabright250@gmail.com"
            aria-label="Email manzikainabright250@gmail.com"
          >
            <svg className="footer-social-icon footer-gmail-icon" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="2" y="4" width="20" height="16" rx="3" fill="white" />
              <path d="M4 17V6.8c0-1.1 1.3-1.7 2.2-1L12 10.5l5.8-4.7c.9-.7 2.2-.1 2.2 1V17" fill="none" stroke="#EA4335" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M4 9v8" fill="none" stroke="#4285F4" strokeWidth="2.4" strokeLinecap="round" />
              <path d="M20 9v8" fill="none" stroke="#34A853" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
          </a>
        </nav>
        <p>STORIES IN MOTION. MADE WITH PURPOSE.</p>
      </footer>

      {adminOpen && <AdminPanel onClose={() => setAdminOpen(false)} onContentUpdated={refreshContent} />}
    </main>
  );
}

export default App;
