import "./globals.css";

export const metadata = {
  title: "Stamp Layer Kit",
  description:
    "Split an image into single-colour layers for multi-colour stamps and download the kit.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
