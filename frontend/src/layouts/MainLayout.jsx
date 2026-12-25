import { Navbar } from "../components/layout/Navbar";
import { Footer } from "../components/layout/Footer";

export function MainLayout({ children }) {
  return (
    <div className="min-h-screen flex flex-col bg-[#F4F1E8] ivory-grain text-[#202522]">
      <Navbar />
      <main className="flex-1 w-full">{children}</main>
      <Footer />
    </div>
  );
}
