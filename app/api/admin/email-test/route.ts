import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { isAdmin } from "@/lib/admin";
import { Resend } from "resend";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!isAdmin(session?.user?.email)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { testEmail } = await req.json();

  if (!testEmail) {
    return NextResponse.json({ error: "testEmail is required" }, { status: 400 });
  }

  // Check environment variables
  const hasResendKey = !!process.env.RESEND_API_KEY;
  const hasEmailFrom = !!process.env.EMAIL_FROM;

  if (!hasResendKey) {
    return NextResponse.json({
      error: "RESEND_API_KEY is not configured",
      config: {
        RESEND_API_KEY: false,
        EMAIL_FROM: hasEmailFrom,
      }
    }, { status: 500 });
  }

  // Try to send a test email
  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const result = await resend.emails.send({
      from: process.env.EMAIL_FROM || "Beef <onboarding@resend.dev>",
      to: testEmail,
      subject: "Beef Email Test",
      html: `
        <div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:40px 20px;">
          <h1 style="color:#D4A574;margin:0 0 20px;">Email Test Successful!</h1>
          <p style="color:#E5E5E5;line-height:1.6;">
            Your Beef email system is working correctly. You should receive notifications for:
          </p>
          <ul style="color:#A89885;line-height:1.8;">
            <li>When someone accepts your beef</li>
            <li>When a beef is judged</li>
          </ul>
          <p style="color:#A89885;font-size:12px;margin-top:30px;">
            Sent from ${process.env.EMAIL_FROM || "Beef <onboarding@resend.dev>"}
          </p>
        </div>
      `,
    });

    console.log("Test email sent:", result);

    return NextResponse.json({
      success: true,
      message: `Test email sent to ${testEmail}`,
      result,
      config: {
        RESEND_API_KEY: true,
        EMAIL_FROM: hasEmailFrom,
        from: process.env.EMAIL_FROM || "Beef <onboarding@resend.dev>",
      }
    });
  } catch (err: any) {
    console.error("Email test failed:", err);
    return NextResponse.json({
      error: err.message || "Failed to send test email",
      details: err,
      config: {
        RESEND_API_KEY: true,
        EMAIL_FROM: hasEmailFrom,
      }
    }, { status: 500 });
  }
}
