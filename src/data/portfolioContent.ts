export interface CraftPillar {
  kanji: string;
  index: string;
  title: string;
  tag: string;
  summary: string;
  highlights: string[];
}

export interface ProjectItem {
  id: string;
  number: string;
  kanji: string;
  category: string;
  title: string;
  subtitle: string;
  description: string;
  metrics: string[];
  stack: string[];
  landmarkId: string;
  landmarkLabel: string;
  accent: string;
}

export interface JourneyMilestone {
  phase: string;
  period: string;
  kanji: string;
  role: string;
  title: string;
  description: string;
  tags: string[];
}

export const PORTFOLIO_PROFILE = {
  nameFirst: 'Gabriel',
  nameLast: 'Nixson',
  seal: '作品集',
  eyebrow: 'PORTFOLIO',
  disciplines: ['GAME', 'WEB', '3D', 'AI & ML', 'PRODUCT'],
  tagline: 'Crafting intelligent systems, interactive 3D worlds, and tactile web products where engineering meets art.',
  socials: [
    {
      id: 'instagram',
      label: 'Instagram',
      href: 'https://instagram.com',
    },
    {
      id: 'linkedin',
      label: 'LinkedIn',
      href: 'https://linkedin.com',
    },
    {
      id: 'github',
      label: 'GitHub',
      href: 'https://github.com',
    },
  ],
};

export const CRAFT_PILLARS: CraftPillar[] = [
  {
    kanji: '智',
    index: '01',
    title: 'AI Agents & ML Systems',
    tag: 'INTELLIGENCE',
    summary:
      'Architecting autonomous multi-agent workflows, grounded RAG pipelines, and low-latency inference systems that reason, act, and adapt reliably in production.',
    highlights: ['Multi-Agent Orchestration', 'Evaluation & Telemetry', 'Tool-Use & RAG'],
  },
  {
    kanji: '界',
    index: '02',
    title: 'Real-Time 3D & WebGL',
    tag: 'SPATIAL WEB',
    summary:
      'Building responsive 60fps browser worlds with Three.js, custom GLSL shaders, BVH physics, and procedural Blender pipelines optimized for every screen.',
    highlights: ['Three.js & Custom GLSL', 'BVH Collision Physics', 'Procedural Blender Pipelines'],
  },
  {
    kanji: '遊',
    index: '03',
    title: 'Game Feel & Kinematics',
    tag: 'INTERACTIVE',
    summary:
      'Designing character controllers, spring-arm cameras, procedural particle VFX, and tactile feedback loops that turn web experiences into playable realms.',
    highlights: ['Character Locomotion', 'Skadoosh Particle Physics', 'Camera Choreography'],
  },
  {
    kanji: '造',
    index: '04',
    title: 'Product Engineering',
    tag: 'FULL-STACK',
    summary:
      'Shipping end-to-end interfaces from kinetic typography and editorial storytelling to resilient TypeScript architectures with obsessive polish.',
    highlights: ['Scroll Choreography', 'TypeScript Architecture', 'Design Systems'],
  },
];

export const FEATURED_WORKS: ProjectItem[] = [
  {
    id: 'coastal-samurai-island',
    number: '01',
    kanji: '島',
    category: '3D WORLD • WEBGL • PROCEDURAL',
    title: 'Coastal Samurai Archipelago',
    subtitle: 'Playable Browser-First 3D Portfolio Realm',
    description:
      'A handcrafted Japanese island built from a 2,900-line procedural Blender 5.0 pipeline, featuring BVH stair-aware locomotion, dynamic 24-hour atmosphere, real top-down cartographic map capture, and physics-driven sakura teleportation.',
    metrics: ['60 FPS WebGL', '9 Explorable Landmarks', '1.24 MB Draco GLB'],
    stack: ['Three.js', 'TypeScript', 'three-mesh-bvh', 'Blender Python', 'GLSL'],
    landmarkId: 'summit_keep',
    landmarkLabel: 'Visit Mooncrest Summit',
    accent: '#c22929',
  },
  {
    id: 'autonomous-agent-studio',
    number: '02',
    kanji: '魂',
    category: 'AI AGENTS • ML SYSTEMS',
    title: 'Autonomous Multi-Agent Engine',
    subtitle: 'Tool-Using Reasoning & Memory Architecture',
    description:
      'An orchestration framework pairing structured planning graphs, semantic tool routing, and deterministic verification loops so LLM agents execute complex engineering workflows safely and transparently.',
    metrics: ['Sub-400ms Routing', 'Verified Tool Loops', 'Streaming Traces'],
    stack: ['Python', 'PyTorch', 'LangGraph', 'FastAPI', 'Vector Search'],
    landmarkId: 'imperial_garden',
    landmarkLabel: 'Visit Imperial Garden',
    accent: '#c89b3c',
  },
  {
    id: 'kinetic-web-craft',
    number: '03',
    kanji: '墨',
    category: 'WEB • PRODUCT • SHADERS',
    title: 'Kinetic Editorial & Spatial UI',
    subtitle: 'Scroll-Driven Storytelling & Design Engineering',
    description:
      'Bridging sumi-e editorial art direction with hardware-accelerated scroll choreography, live canvas particle simulation, and seamless DOM-to-WebGL portal transitions.',
    metrics: ['Zero-Dependency Scroll', 'Fluid 60fps Masks', 'Responsive Craft'],
    stack: ['TypeScript', 'Vite', 'Canvas 2D', 'CSS Clip-Path', 'WebGL'],
    landmarkId: 'waterfall_bridge',
    landmarkLabel: 'Visit Moonfall Bridge',
    accent: '#2c8c99',
  },
];

export const JOURNEY_MILESTONES: JourneyMilestone[] = [
  {
    phase: '01',
    period: 'FOUNDATION',
    kanji: '起',
    role: 'Systems & Software Craft',
    title: 'Full-Stack Web & Interactive Graphics',
    description:
      'Built high-craft web applications, real-time visualizations, and component architectures focused on speed, responsiveness, and visual precision.',
    tags: ['TypeScript', 'React', 'WebGL', 'UI Systems'],
  },
  {
    phase: '02',
    period: 'EXPANSION',
    kanji: '承',
    role: '3D Worlds & Procedural Pipelines',
    title: 'Blender Automation & Real-Time Engines',
    description:
      'Combined Python geometry generation in Blender with Three.js, BVH spatial indexing, and custom shaders to ship rich playable worlds directly in the browser.',
    tags: ['Blender Python', 'Three.js', 'GLSL', 'Character Rigging'],
  },
  {
    phase: '03',
    period: 'INTELLIGENCE',
    kanji: '転',
    role: 'AI Agent & ML Engineering',
    title: 'Autonomous Agents, RAG & Applied ML',
    description:
      'Focused on building reliable AI agents, evaluation harnesses, retrieval pipelines, and intelligent interfaces that turn frontier models into real products.',
    tags: ['AI Agents', 'LLMs', 'PyTorch', 'Evaluation'],
  },
  {
    phase: '04',
    period: 'NOW',
    kanji: '結',
    role: 'Creative Technologist & AI Engineer',
    title: 'Merging Intelligent Agents with Spatial Worlds',
    description:
      'Designing the next generation of interactive web software—where autonomous intelligence, 3D storytelling, and human-centered product design meet.',
    tags: ['Spatial AI', 'Creative Dev', 'Product Engineering'],
  },
];
