import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ThemeCards } from "@/components/theme/theme-choice";

export const metadata = { title: "Appearance" };

export default function AppearancePage() {
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Theme</CardTitle>
        <CardDescription>Applies to your account only. Printed bills and reports stay the same.</CardDescription>
      </CardHeader>
      <CardContent>
        <ThemeCards />
      </CardContent>
    </Card>
  );
}
