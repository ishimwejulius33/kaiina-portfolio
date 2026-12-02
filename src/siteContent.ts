export interface WorkItem {
  id: string;
  title: string;
  description: string;
  video_url: string | null;
  image_url: string | null;
  sort_order: number;
  created_at: string;
}

export interface ContactLink {
  id: string;
  platform: string;
  label: string;
  url: string;
  sort_order: number;
  created_at: string;
}

export const defaultWorkItems: WorkItem[] = [
  {
    id: "default-production",
    title: "Video Production",
    description: "From the first idea through the final cut, every detail serves the story.",
    video_url: null,
    image_url: null,
    sort_order: 1,
    created_at: "",
  },
  {
    id: "default-cinematography",
    title: "Cinematography",
    description: "Intentional framing and light that make each moment feel memorable.",
    video_url: null,
    image_url: null,
    sort_order: 2,
    created_at: "",
  },
  {
    id: "default-direction",
    title: "Creative Direction",
    description: "A clear creative vision that brings the message and visuals together.",
    video_url: null,
    image_url: null,
    sort_order: 3,
    created_at: "",
  },
];

export const defaultContactLinks: ContactLink[] = [
  {
    id: "default-whatsapp",
    platform: "WhatsApp",
    label: "Chat on WhatsApp",
    url: "https://wa.me/250798882402",
    sort_order: 1,
    created_at: "",
  },
  {
    id: "default-phone",
    platform: "Phone",
    label: "Call +250798882402",
    url: "tel:+250798882402",
    sort_order: 2,
    created_at: "",
  },
];

export function getSafeUrl(value: string, allowContactProtocols = false): string | null {
  try {
    const url = new URL(value);
    const allowedProtocols = allowContactProtocols
      ? ["https:", "http:", "tel:", "mailto:"]
      : ["https:", "http:"];
    return allowedProtocols.includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}
