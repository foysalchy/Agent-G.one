"use client";

const CODE = `try{if(localStorage.getItem("theme")==="light")document.documentElement.dataset.theme="light"}catch(e){}`;

/** Applies the saved theme before the first paint (see Next's "preventing flash before hydration" guide). */
export default function ThemeScript() {
  return <script type={typeof window === "undefined" ? "text/javascript" : "text/plain"} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: CODE }} />;
}
