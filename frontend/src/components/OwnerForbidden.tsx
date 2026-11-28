import Link from "next/link";
import React from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { OWNER_FORBIDDEN_TEXT } from "@/lib/owner";

export function OwnerForbidden() {
  return (
    <Card className="mx-auto max-w-lg bg-secondary-background">
      <CardHeader>
        <CardTitle className="text-xl text-red-700">{OWNER_FORBIDDEN_TEXT}</CardTitle>
      </CardHeader>
      <CardContent>
        <Alert className="bg-red-100">
          <AlertTitle>عدم دسترسی</AlertTitle>
          <AlertDescription>
            این بخش فقط برای مالک مجموعه در دسترس است و امکان مشاهده اطلاعات دیگران وجود ندارد.
          </AlertDescription>
        </Alert>
      </CardContent>
      <CardFooter>
        <Link href="/" className={buttonVariants({ variant: "default" })}>
          بازگشت به صفحه اصلی
        </Link>
      </CardFooter>
    </Card>
  );
}
