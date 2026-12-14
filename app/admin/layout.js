// The private review page isn't linked anywhere on the site and asks search
// engines to leave it out of their results.
export const metadata = {
  title: "Admin - Rutherford Bulletin",
  robots: { index: false, follow: false },
  // Without this, saving /admin to a home screen would open the public site.
  manifest: null,
};

export default function AdminLayout({ children }) {
  return children;
}
