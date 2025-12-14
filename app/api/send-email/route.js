// app/api/send-email/route.js
import { NextResponse } from "next/server";
import {
  ADMIN_EMAIL,
  COMPANY_NAME,
  COMPANY_EMAIL,
  sendEmailWithRetry,
} from "../../../utils/email-service";
import {
  generateContactEmailTemplate,
  generateAutoResponseTemplate,
  generateCareerEmailTemplate,
} from "../../../utils/email-templates";
import { handleFileUpload, cleanupFile } from "../../../utils/file-service";
import {
  validateContactForm,
  validateCareerForm,
  sanitizeInput,
  checkIPReputation,
  recordFailedAttempt,
  validateSubmissionTiming,
  checkStringEntropy,
} from "../../../utils/validation";

function logSecurityEvent(ip, event, details) {
  const timestamp = new Date().toISOString();
  console.log(
    `[SECURITY] ${timestamp} | IP: ${ip} | Event: ${event} | Details:`,
    details
  );
}

// Additional check for random-looking content
function detectRandomContent(data, formType) {
  const fieldsToCheck =
    formType === "contact"
      ? [data.name, data.message, data.company]
      : [data.fullName, data.message];

  let suspiciousScore = 0;
  const reasons = [];

  for (const field of fieldsToCheck) {
    if (!field) continue;

    const entropy = checkStringEntropy(field);

    // High entropy suggests random characters
    if (entropy > 4.5) {
      suspiciousScore += 20;
      reasons.push(`High entropy detected in field: ${entropy.toFixed(2)}`);
    }

    // Check for mixed case without spaces (typical bot pattern)
    if (
      field.length > 15 &&
      /^[A-Z][a-z]+[A-Z][a-z]+$/.test(field) &&
      !field.includes(" ")
    ) {
      suspiciousScore += 15;
      reasons.push("Suspicious mixed-case pattern without spaces");
    }

    // Check for lack of vowels (random strings often have this)
    const vowelRatio = (field.match(/[aeiou]/gi) || []).length / field.length;
    if (vowelRatio < 0.2 && field.length > 10) {
      suspiciousScore += 15;
      reasons.push(`Low vowel ratio: ${vowelRatio.toFixed(2)}`);
    }
  }

  return { suspiciousScore, reasons };
}

export async function POST(req) {
  let uploadedFilePath = null;

  const forwardedFor = req.headers.get("x-forwarded-for");
  const clientIp = forwardedFor
    ? forwardedFor.split(",")[0]
    : req.headers.get("x-real-ip") ?? "127.0.0.1";

  try {
    // Check IP reputation
    const ipCheck = checkIPReputation(clientIp);
    if (!ipCheck.allowed) {
      logSecurityEvent(clientIp, "BLOCKED_IP", { reason: ipCheck.reason });
      return NextResponse.json(
        {
          error:
            "Access denied. Please contact support if you believe this is an error.",
        },
        { status: 403 }
      );
    }

    const formData = await req.formData();
    const formType = formData.get("formType") || "contact";
    const submissionTime = formData.get("submissionTime");

    // Check honeypot field
    const honeypot = formData.get("website_url");
    if (honeypot) {
      logSecurityEvent(clientIp, "BOT_DETECTED", {
        honeypotValue: honeypot,
        formType,
      });
      recordFailedAttempt(clientIp, "honeypot_triggered");
      return NextResponse.json(
        { message: "Email sent successfully" },
        { status: 200 }
      );
    }

    // Time-based validation - Check if form was submitted too quickly
    if (submissionTime) {
      const timeTaken = (Date.now() - parseInt(submissionTime)) / 1000;

      // If submitted in less than 3 seconds, likely a bot
      if (timeTaken < 3) {
        logSecurityEvent(clientIp, "SUBMISSION_TOO_FAST", {
          timeTaken,
          formType,
        });
        recordFailedAttempt(clientIp, "too_fast");

        // Return success to waste bot's time
        return NextResponse.json(
          { message: "Email sent successfully" },
          { status: 200 }
        );
      }

      // If submitted after 1 hour, session likely expired
      if (timeTaken > 3600) {
        logSecurityEvent(clientIp, "SUBMISSION_TOO_SLOW", {
          timeTaken,
          formType,
        });
        return NextResponse.json(
          { error: "Session expired. Please refresh and try again." },
          { status: 400 }
        );
      }
    }

    // Validate submission timing based on IP
    const timingCheck = validateSubmissionTiming(clientIp, 3);
    if (!timingCheck.valid) {
      logSecurityEvent(clientIp, "TIMING_VIOLATION", timingCheck);
      recordFailedAttempt(clientIp, "timing_violation");
      return NextResponse.json(
        { message: "Email sent successfully" },
        { status: 200 }
      );
    }

    const attachments = [];
    let data = {};
    let validation;

    if (formType === "contact") {
      data = {
        name: sanitizeInput(formData.get("name") || ""),
        email: sanitizeInput(formData.get("email") || ""),
        company: sanitizeInput(formData.get("company") || ""),
        message: sanitizeInput(formData.get("message") || ""),
      };

      validation = validateContactForm(data);
    } else if (formType === "career") {
      data = {
        fullName: sanitizeInput(formData.get("fullName") || ""),
        email: sanitizeInput(formData.get("email") || ""),
        phone: sanitizeInput(formData.get("phone") || ""),
        salary: sanitizeInput(formData.get("salary") || ""),
        role: sanitizeInput(formData.get("role") || ""),
        qualification: sanitizeInput(formData.get("qualification") || ""),
        experience: sanitizeInput(formData.get("experience") || ""),
        message: sanitizeInput(formData.get("message") || ""),
      };

      validation = validateCareerForm(data);

      const file = formData.get("cvFile");
      if (file) {
        const fileResult = await handleFileUpload(file, "cv");

        if (!fileResult.success) {
          logSecurityEvent(clientIp, "FILE_UPLOAD_REJECTED", {
            reason: fileResult.message,
            fileName: file.name,
            fileSize: file.size,
            fileType: file.type,
          });
          return NextResponse.json(
            { error: fileResult.message },
            { status: 400 }
          );
        }

        uploadedFilePath = fileResult.filePath;
        attachments.push({
          filename: fileResult.fileName,
          path: fileResult.filePath,
        });
      }
    } else {
      logSecurityEvent(clientIp, "INVALID_FORM_TYPE", { formType });
      return NextResponse.json({ error: "Invalid form type" }, { status: 400 });
    }

    // Check validation results
    if (!validation.valid) {
      logSecurityEvent(clientIp, "VALIDATION_FAILED", {
        formType,
        errors: validation.errors,
        spamScore: validation.spamScore,
      });

      recordFailedAttempt(clientIp, "validation_failed");

      return NextResponse.json(
        {
          error: "Please check your submission for errors",
          errors: validation.errors,
        },
        { status: 400 }
      );
    }

    // Additional check for random-looking content
    const randomCheck = detectRandomContent(data, formType);
    if (randomCheck.suspiciousScore > 30) {
      logSecurityEvent(clientIp, "RANDOM_CONTENT_DETECTED", {
        formType,
        score: randomCheck.suspiciousScore,
        reasons: randomCheck.reasons,
        data: {
          email: data.email,
          name: data.fullName || data.name,
        },
      });

      recordFailedAttempt(clientIp, "random_content");

      return NextResponse.json(
        {
          error:
            "Your submission has been flagged for review. Our team will contact you if needed.",
        },
        { status: 403 }
      );
    }

    // Check for suspicious content
    if (validation.suspicious || validation.spamScore >= 20) {
      logSecurityEvent(clientIp, "SUSPICIOUS_CONTENT_DETECTED", {
        formType,
        spamScore: validation.spamScore,
        data: {
          email: data.email,
          name: data.fullName || data.name,
        },
      });

      recordFailedAttempt(clientIp, "suspicious_content");

      return NextResponse.json(
        {
          error:
            "Your submission has been flagged for review. Our team will contact you if needed.",
        },
        { status: 403 }
      );
    }

    // Prepare email templates
    let adminSubject = "";
    let adminTemplate = "";
    let userSubject = "";
    let userTemplate = "";

    if (formType === "contact") {
      adminSubject = `New Contact Form Submission from ${data.name}`;
      adminTemplate = generateContactEmailTemplate(data);
      userSubject = `Thank you for contacting ${COMPANY_NAME}`;
      userTemplate = generateAutoResponseTemplate(data, false);
    } else if (formType === "career") {
      adminSubject = `New Job Application: ${data.role} - ${data.fullName}`;
      adminTemplate = generateCareerEmailTemplate(data, attachments.length > 0);
      userSubject = `Thank you for your application to ${COMPANY_NAME}: ${data.role}`;
      userTemplate = generateAutoResponseTemplate(data, true);
    }

    // Send admin email
    const adminMailOptions = {
      from: `"${COMPANY_NAME}" <${COMPANY_EMAIL}>`,
      to: ADMIN_EMAIL,
      subject: adminSubject,
      html: adminTemplate,
      attachments: attachments,
    };
    await sendEmailWithRetry(adminMailOptions);

    // Send user confirmation email
    const userMailOptions = {
      from: `"${COMPANY_NAME}" <${COMPANY_EMAIL}>`,
      to: data.email,
      subject: userSubject,
      html: userTemplate,
    };
    await sendEmailWithRetry(userMailOptions);

    logSecurityEvent(clientIp, "SUBMISSION_SUCCESS", {
      formType,
      email: data.email,
    });

    return NextResponse.json(
      { message: "Emails sent successfully" },
      { status: 200 }
    );
  } catch (error) {
    console.error("Email sending failed:", error);
    logSecurityEvent(clientIp, "SUBMISSION_ERROR", {
      error: error.message,
    });

    return NextResponse.json(
      { error: "Failed to send emails. Please try again later." },
      { status: 500 }
    );
  } finally {
    if (uploadedFilePath) {
      await cleanupFile(uploadedFilePath);
    }
  }
}

// // app/api/send-email/route.js
// import { NextResponse } from "next/server";
// import {
//   ADMIN_EMAIL,
//   COMPANY_NAME,
//   COMPANY_EMAIL,
//   sendEmailWithRetry,
// } from "../../../utils/email-service";
// import {
//   generateContactEmailTemplate,
//   generateAutoResponseTemplate,
//   generateCareerEmailTemplate,
// } from "../../../utils/email-templates";
// import { handleFileUpload, cleanupFile } from "../../../utils/file-service";
// import {
//   validateContactForm,
//   validateCareerForm,
//   sanitizeInput,
//   checkIPReputation,
//   recordFailedAttempt,
// } from "../../../utils/validation";

// // Logging function for security events
// function logSecurityEvent(ip, event, details) {
//   const timestamp = new Date().toISOString();
//   console.log(
//     `[SECURITY] ${timestamp} | IP: ${ip} | Event: ${event} | Details:`,
//     details
//   );
//   // In production, send this to a logging service or database
// }

// export async function POST(req) {
//   let uploadedFilePath = null;

//   // Get client IP
//   const forwardedFor = req.headers.get("x-forwarded-for");
//   const clientIp = forwardedFor
//     ? forwardedFor.split(",")[0]
//     : req.headers.get("x-real-ip") ?? "127.0.0.1";

//   try {
//     // Check IP reputation
//     const ipCheck = checkIPReputation(clientIp);
//     if (!ipCheck.allowed) {
//       logSecurityEvent(clientIp, "BLOCKED_IP", { reason: ipCheck.reason });
//       return NextResponse.json(
//         {
//           error:
//             "Access denied. Please contact support if you believe this is an error.",
//         },
//         { status: 403 }
//       );
//     }

//     // Parse form data
//     const formData = await req.formData();
//     const formType = formData.get("formType") || "contact";

//     // Check honeypot field
//     const honeypot = formData.get("website_url");
//     if (honeypot) {
//       logSecurityEvent(clientIp, "BOT_DETECTED", {
//         honeypotValue: honeypot,
//         formType,
//       });
//       recordFailedAttempt(clientIp, "honeypot_triggered");

//       // Return success to bot to waste its time
//       return NextResponse.json(
//         { message: "Email sent successfully" },
//         { status: 200 }
//       );
//     }

//     const attachments = [];

//     // Extract and sanitize form data
//     let data = {};
//     let validation;

//     if (formType === "contact") {
//       data = {
//         name: sanitizeInput(formData.get("name") || ""),
//         email: sanitizeInput(formData.get("email") || ""),
//         company: sanitizeInput(formData.get("company") || ""),
//         message: sanitizeInput(formData.get("message") || ""),
//       };

//       // Validate contact form
//       validation = validateContactForm(data);
//     } else if (formType === "career") {
//       data = {
//         fullName: sanitizeInput(formData.get("fullName") || ""),
//         email: sanitizeInput(formData.get("email") || ""),
//         phone: sanitizeInput(formData.get("phone") || ""),
//         salary: sanitizeInput(formData.get("salary") || ""),
//         role: sanitizeInput(formData.get("role") || ""),
//         qualification: sanitizeInput(formData.get("qualification") || ""),
//         experience: sanitizeInput(formData.get("experience") || ""),
//         message: sanitizeInput(formData.get("message") || ""),
//       };

//       // Validate career form
//       validation = validateCareerForm(data);

//       // Handle CV file upload
//       const file = formData.get("cvFile");
//       if (file) {
//         const fileResult = await handleFileUpload(file, "cv");

//         if (!fileResult.success) {
//           logSecurityEvent(clientIp, "FILE_UPLOAD_REJECTED", {
//             reason: fileResult.message,
//             fileName: file.name,
//             fileSize: file.size,
//             fileType: file.type,
//           });
//           return NextResponse.json(
//             { error: fileResult.message },
//             { status: 400 }
//           );
//         }

//         uploadedFilePath = fileResult.filePath;
//         attachments.push({
//           filename: fileResult.fileName,
//           path: fileResult.filePath,
//         });
//       }
//     } else {
//       logSecurityEvent(clientIp, "INVALID_FORM_TYPE", { formType });
//       return NextResponse.json({ error: "Invalid form type" }, { status: 400 });
//     }

//     // Check validation results
//     if (!validation.valid) {
//       logSecurityEvent(clientIp, "VALIDATION_FAILED", {
//         formType,
//         errors: validation.errors,
//         spamScore: validation.spamScore,
//       });

//       recordFailedAttempt(clientIp, "validation_failed");

//       return NextResponse.json(
//         {
//           error: "Please check your submission for errors",
//           errors: validation.errors,
//         },
//         { status: 400 }
//       );
//     }

//     // Check for suspicious content
//     if (validation.suspicious || validation.spamScore >= 20) {
//       logSecurityEvent(clientIp, "SUSPICIOUS_CONTENT_DETECTED", {
//         formType,
//         spamScore: validation.spamScore,
//         data: {
//           email: data.email,
//           name: data.fullName || data.name,
//         },
//       });

//       recordFailedAttempt(clientIp, "suspicious_content");

//       // Block suspicious submissions
//       return NextResponse.json(
//         {
//           error:
//             "Your submission has been flagged for review. Our team will contact you if needed.",
//         },
//         { status: 403 }
//       );
//     }

//     // Prepare email templates
//     let adminSubject = "";
//     let adminTemplate = "";
//     let userSubject = "";
//     let userTemplate = "";

//     if (formType === "contact") {
//       adminSubject = `New Contact Form Submission from ${data.name}`;
//       adminTemplate = generateContactEmailTemplate(data);
//       userSubject = `Thank you for contacting ${COMPANY_NAME}`;
//       userTemplate = generateAutoResponseTemplate(data, false);
//     } else if (formType === "career") {
//       adminSubject = `New Job Application: ${data.role} - ${data.fullName}`;
//       adminTemplate = generateCareerEmailTemplate(data, attachments.length > 0);
//       userSubject = `Thank you for your application to ${COMPANY_NAME}: ${data.role}`;
//       userTemplate = generateAutoResponseTemplate(data, true);
//     }

//     // Send admin email
//     const adminMailOptions = {
//       from: `"${COMPANY_NAME}" <${COMPANY_EMAIL}>`,
//       to: ADMIN_EMAIL,
//       subject: adminSubject,
//       html: adminTemplate,
//       attachments: attachments,
//     };
//     await sendEmailWithRetry(adminMailOptions);

//     // Send user confirmation email
//     const userMailOptions = {
//       from: `"${COMPANY_NAME}" <${COMPANY_EMAIL}>`,
//       to: data.email,
//       subject: userSubject,
//       html: userTemplate,
//     };
//     await sendEmailWithRetry(userMailOptions);

//     // Log successful submission
//     logSecurityEvent(clientIp, "SUBMISSION_SUCCESS", {
//       formType,
//       email: data.email,
//     });

//     return NextResponse.json(
//       { message: "Emails sent successfully" },
//       { status: 200 }
//     );
//   } catch (error) {
//     console.error("Email sending failed:", error);
//     logSecurityEvent(clientIp, "SUBMISSION_ERROR", {
//       error: error.message,
//     });

//     return NextResponse.json(
//       { error: "Failed to send emails. Please try again later." },
//       { status: 500 }
//     );
//   } finally {
//     // Cleanup uploaded file
//     if (uploadedFilePath) {
//       await cleanupFile(uploadedFilePath);
//     }
//   }
// }

// import { NextResponse } from "next/server";
// import {
//   ADMIN_EMAIL,
//   COMPANY_NAME,
//   COMPANY_EMAIL,
//   sendEmailWithRetry,
// } from "../../../utils/email-service";
// import {
//   generateContactEmailTemplate,
//   generateAutoResponseTemplate,
//   generateCareerEmailTemplate,
// } from "../../../utils/email-templates";
// import { handleFileUpload, cleanupFile } from "../../../utils/file-service";

// export async function POST(req) {
//   let uploadedFilePath = null;

//   try {
//     // Parse form data
//     const formData = await req.formData();
//     const formType = formData.get("formType") || "contact";
//     const attachments = [];

//     // Handle file upload for career applications
//     if (formType === "career") {
//       const file = formData.get("cvFile");
//       if (file) {
//         const fileResult = await handleFileUpload(file, "cv");

//         if (!fileResult.success) {
//           return NextResponse.json(
//             { error: fileResult.message },
//             { status: 400 }
//           );
//         }

//         uploadedFilePath = fileResult.filePath;
//         attachments.push({
//           filename: fileResult.fileName,
//           path: fileResult.filePath,
//         });
//       }
//     }

//     // Extract form data based on form type
//     let data = {};
//     let adminSubject = "";
//     let adminTemplate = "";
//     let userSubject = "";
//     let userTemplate = "";

//     if (formType === "contact") {
//       // Handle contact form submission
//       data = {
//         name: formData.get("name") || "",
//         email: formData.get("email") || "",
//         company: formData.get("company") || "",
//         message: formData.get("message") || "",
//       };

//       adminSubject = `New Contact Form Submission from ${data.name}`;
//       adminTemplate = generateContactEmailTemplate(data);
//       userSubject = "Thank you for contacting Quira Resource";
//       userTemplate = generateAutoResponseTemplate(data, false);
//     } else if (formType === "career") {
//       // Handle career application submission
//       data = {
//         fullName: formData.get("fullName") || "",
//         email: formData.get("email") || "",
//         phone: formData.get("phone") || "",
//         salary: formData.get("salary") || "",
//         role: formData.get("role") || "",
//         qualification: formData.get("qualification") || "",
//         experience: formData.get("experience") || "",
//         message: formData.get("message") || "",
//       };

//       adminSubject = `New Job Application: ${data.role} - ${data.fullName}`;
//       adminTemplate = generateCareerEmailTemplate(data, attachments.length > 0);
//       userSubject = `Thank you for your application to Quira Resource: ${data.role}`;
//       userTemplate = generateAutoResponseTemplate(data, true);
//     }

//     // Send admin email
//     const adminMailOptions = {
//       from: `"${COMPANY_NAME}" <${COMPANY_EMAIL}>`,
//       to: ADMIN_EMAIL,
//       subject: adminSubject,
//       html: adminTemplate,
//       attachments: attachments,
//     };
//     await sendEmailWithRetry(adminMailOptions);

//     // Send user confirmation email
//     const userMailOptions = {
//       from: `"${COMPANY_NAME}" <${COMPANY_EMAIL}>`,
//       to: formType === "contact" ? data.email : data.email,
//       subject: userSubject,
//       html: userTemplate,
//     };
//     await sendEmailWithRetry(userMailOptions);

//     return NextResponse.json(
//       { message: "Emails sent successfully" },
//       { status: 200 }
//     );
//   } catch (error) {
//     console.error("Email sending failed:", error);
//     return NextResponse.json(
//       { error: "Failed to send emails. Please try again later." },
//       { status: 500 }
//     );
//   } finally {
//     if (uploadedFilePath) {
//       await cleanupFile(uploadedFilePath);
//     }
//   }
// }
