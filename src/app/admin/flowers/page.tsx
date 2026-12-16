"use client";

import { useEffect } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { AdminFlowersView } from "@/components/flowers/admin-flowers-view";
import { useLanguage } from "@/contexts/LanguageContext";
import { usePageTitle } from "@/lib/page-title";

export default function AdminFlowersPage() {
    const { data: session, status } = useSession();
    const router = useRouter();
    const { t } = useLanguage();
    usePageTitle(t.flowers.admin.title);

    useEffect(() => {
        if (status === "loading") return;
        if (!session?.user || session.user.role !== "admin") {
            router.push("/");
        }
    }, [session, status, router]);

    if (status === "loading" || !session?.user || session.user.role !== "admin") {
        return (
            <div className="flex items-center justify-center min-h-[60vh]">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
        );
    }

    return <AdminFlowersView />;
}
