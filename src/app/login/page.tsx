import { redirect } from "next/navigation";
import { currentUser } from "@/server/auth";
import { LoginForm } from "./LoginForm";
import { Logo } from "@/components/icons";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return (
    <div className="login">
      <section className="card">
        <div className="ch">
          <div className="brand">
            <Logo />
            <b>RentOS</b>
          </div>
        </div>
        <div className="pad">
          <LoginForm />
        </div>
      </section>
    </div>
  );
}
