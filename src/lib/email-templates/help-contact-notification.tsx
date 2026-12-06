import * as React from "react";
import {
  Body,
  Container,
  Heading,
  Hr,
  Html,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import { BrandFooter, BrandHeader, EmailHead, brandColors, styles } from "./_brand";
import type { TemplateEntry } from "./registry";

interface Props {
  publicOrigin?: string;
  name?: string;
  email?: string;
  topic?: string;
  message?: string;
  variant?: "help" | "bug" | "enterprise";
  company?: string;
  teamSize?: string;
  url?: string;
  userAgent?: string;
}

const Email = ({
  publicOrigin,
  name = "Unknown",
  email = "unknown@example.com",
  topic = "(no subject)",
  message = "",
  variant = "help",
  company = "",
  teamSize = "",
  url = "",
  userAgent = "",
}: Props) => (
  <Html lang="en" dir="ltr">
    <EmailHead />
    <Preview>
      {variant === "enterprise"
        ? "New enterprise inquiry"
        : variant === "bug"
          ? "New bug report"
          : "New help request"}{" "}
      from {name}
    </Preview>
    <Body className="kova-email-body" style={styles.main}>
      <Container className="kova-email-container" style={styles.container}>
        <BrandHeader />
        <Heading className="kova-heading" style={styles.h1}>
          {variant === "enterprise"
            ? "Enterprise inquiry"
            : variant === "bug"
              ? "Bug report"
              : "Help request"}
        </Heading>
        <Text className="kova-muted" style={{ ...styles.text, color: brandColors.muted }}>
          From {name} &lt;{email}&gt;
        </Text>
        <Hr
          className="kova-divider"
          style={{ borderColor: brandColors.border, margin: "22px 0" }}
        />
        <Section>
          {variant === "enterprise" && (
            <>
              <Text className="kova-muted" style={styles.label}>
                Company
              </Text>
              <Text className="kova-text" style={styles.text}>
                {company}
              </Text>
              <Text className="kova-muted" style={styles.label}>
                Team size
              </Text>
              <Text className="kova-text" style={styles.text}>
                {teamSize}
              </Text>
            </>
          )}
          <Text className="kova-muted" style={styles.label}>
            Topic
          </Text>
          <Text className="kova-text" style={styles.text}>
            {topic}
          </Text>
          <Text className="kova-muted" style={styles.label}>
            Message
          </Text>
          <Text className="kova-text" style={{ ...styles.text, whiteSpace: "pre-wrap" }}>
            {message}
          </Text>
        </Section>
        <Hr
          className="kova-divider"
          style={{ borderColor: brandColors.border, margin: "22px 0" }}
        />
        <Text className="kova-muted" style={{ ...styles.footerText, wordBreak: "break-all" }}>
          URL: {url || "—"}
        </Text>
        <Text className="kova-muted" style={{ ...styles.footerText, wordBreak: "break-all" }}>
          User agent: {userAgent || "—"}
        </Text>
        <BrandFooter publicOrigin={publicOrigin} />
      </Container>
    </Body>
  </Html>
);

export const template = {
  component: Email,
  subject: (data: Record<string, unknown>) =>
    `${data.variant === "bug" ? "[Kova bug]" : "[Kova help]"} ${data.topic || "New request"}`,
  displayName: "Help / bug - internal notification",
  to: "support@kovagpt.com",
  previewData: {
    name: "Jane Doe",
    email: "jane@example.com",
    topic: "Issue with image generation",
    message: "Hi team, when I try to generate an image …",
    variant: "help",
    url: "https://example.com/",
    userAgent: "Mozilla/5.0",
  },
} satisfies TemplateEntry;

// The server chooses the request template from an allowlisted request type.
// A submitted topic, reply address, or arbitrary recipient cannot change it.
export const enterpriseTemplate = {
  component: Email,
  subject: "KovaGPT Enterprise inquiry",
  displayName: "Enterprise inquiry - internal notification",
  to: "developer@kovagpt.com",
  previewData: {
    name: "Review User",
    email: "review@example.invalid",
    topic: "Enterprise subscription",
    variant: "enterprise",
    company: "Example organization",
    teamSize: "50-249",
    message: "Example organization requirements",
  },
} satisfies TemplateEntry;
