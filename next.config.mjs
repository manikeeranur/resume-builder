// react-dom/server (node build) and the react it requires, for routes that
// render resume HTML on the server (lib/renderResumeHtml.js).
const REACT_DOM_SERVER_FILES = [
  "./node_modules/react-dom/package.json",
  "./node_modules/react-dom/server.node.js",
  "./node_modules/react-dom/cjs/react-dom-server*.node.*.js",
  "./node_modules/react/package.json",
  "./node_modules/react/index.js",
  "./node_modules/react/cjs/react.*.js",
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // Don't reuse a cached copy of dynamic pages (editor, profile, dashboard)
    // on client navigation: the 30s default showed pre-edit data after going
    // back to a page you'd just changed.
    staleTimes: { dynamic: 0 },
    // framer-motion isn't in Next 14.2's default list; its barrel pulled ~880
    // modules into every page using <Reorder>/<motion>.
    optimizePackageImports: ["framer-motion"],
    outputFileTracingIncludes: {
      // pdf/png also read app/globals.css and tailwind's preflight CSS at
      // runtime (lib/renderResumeHtml.js) — fs reads the tracer can't see.
      // They also load react-dom/server via an eval'd require (Next forbids
      // importing it in a route's graph), which the tracer can't follow
      // either — without these, production fails with "Cannot find module
      // '/var/task/node_modules/react-dom/server.node.js'". react-dom/server
      // in turn requires node_modules/react, which Next's app router doesn't
      // otherwise ship (it uses its own vendored copy).
      "/api/resumes/[id]/pdf": ["./node_modules/@sparticuz/chromium/bin/**/*", "./app/globals.css", "./node_modules/tailwindcss/lib/css/**/*", ...REACT_DOM_SERVER_FILES],
      "/api/resumes/[id]/png": ["./node_modules/@sparticuz/chromium/bin/**/*", "./app/globals.css", "./node_modules/tailwindcss/lib/css/**/*", ...REACT_DOM_SERVER_FILES],
      "/api/**/*": ["./node_modules/@sparticuz/chromium/bin/**/*"],
      // lib/generateTailwindPreviewCss.js runs the real tailwindcss JIT
      // engine at request time; its `preflight` core plugin loads this CSS
      // file via a runtime fs.readFileSync, not an import/require, so
      // Vercel's build-time file tracer (which only follows static
      // imports) never bundles it — producing an ENOENT that crashes this
      // page's whole Server Component render on Vercel, invisibly (Next
      // hides the message in production), which is why the admin's PDF
      // preview here waits forever for #resume-content and times out.
      "/admin/templates/preview/[templateId]": ["./node_modules/tailwindcss/lib/css/**/*"],
    },
  },
  async redirects() {
    return [
      // Cancellation and refund terms live on one page; keep both URLs from
      // Razorpay's website-verification checklist resolving successfully.
      { source: "/cancellation-policy", destination: "/refund-policy", permanent: true },
    ];
  },
};

export default nextConfig;
