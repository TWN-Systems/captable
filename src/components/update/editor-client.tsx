"use client";

// PATCH (e): Next 15 forbids { ssr: false } in a Server Component, so the dynamic import
// with ssr:false has to live in a Client Component. Upstream has this in a server page.
import dynamic from "next/dynamic";

const Editor = dynamic(() => import("./editor"), { ssr: false });

export default Editor;
