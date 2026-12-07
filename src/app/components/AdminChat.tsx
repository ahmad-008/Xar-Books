"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bot, LoaderCircle, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getErrorMessage } from "@/lib/getErrorMessage";
import { ChatMessage, useAdminChatMutation } from "@/store/api";

const EXAMPLES = [
    "How many orders did we get in the last 7 days?",
    "Show processing orders older than 5 days",
    "Which sellers have the most books for sale?",
    "Show reviews with 2 stars or less",
];

const withLinks = (text: string) =>
    text.split(/(\/(?:admin|sellers|books)\/[\w/-]+)/g).map((part, i) =>
        /^\/(admin|sellers|books)\//.test(part) ? (
            <Link key={i} href={part} className="text-primary underline">{part}</Link>
        ) : (
            part
        )
    );

export default function AdminChat() {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [text, setText] = useState("");
    const [error, setError] = useState("");
    const [sendChat, { isLoading }] = useAdminChatMutation();
    const bottom = useRef<HTMLDivElement>(null);

    useEffect(() => {
        bottom.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages, isLoading]);

    const send = async (question: string) => {
        const clean = question.trim();
        if (!clean || isLoading) return;
        const next: ChatMessage[] = [...messages, { role: "user", text: clean }];
        setMessages(next);
        setText("");
        setError("");
        try {
            const result = await sendChat(next).unwrap();
            setMessages([...next, { role: "model", text: result.reply }]);
        } catch (err) {
            setError(getErrorMessage(err));
        }
    };

    const onSubmit = (e: FormEvent) => {
        e.preventDefault();
        send(text);
    };

    return (
        <div className="flex h-[calc(100vh-10rem)] min-h-[28rem] flex-col rounded-lg border bg-white shadow-sm">
            <div className="flex items-center justify-between border-b p-4">
                <div className="flex items-center gap-2">
                    <Bot className="h-5 w-5 text-primary" />
                    <h1 className="text-lg font-bold">Admin assistant</h1>
                </div>
                {messages.length > 0 && (
                    <Button variant="ghost" size="sm" onClick={() => setMessages([])} className="normal-case tracking-normal">
                        <Trash2 className="mr-1 h-4 w-4" /> New chat
                    </Button>
                )}
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
                {messages.length === 0 && (
                    <div className="space-y-3 text-sm text-gray-600">
                        <p>Ask about orders, books, users, reviews or sales. I can look things up but can&apos;t change anything.</p>
                        <div className="flex flex-wrap gap-2">
                            {EXAMPLES.map((example) => (
                                <button key={example} onClick={() => send(example)} className="rounded-full border px-3 py-1 text-left hover:bg-gray-50">
                                    {example}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                {messages.map((message, i) => (
                    <div key={i} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                        <div className={`max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm ${message.role === "user" ? "bg-primary text-primary-foreground" : "bg-gray-100 text-gray-800"}`}>
                            {message.role === "model" ? withLinks(message.text) : message.text}
                        </div>
                    </div>
                ))}
                {isLoading && (
                    <div className="flex items-center gap-2 text-sm text-gray-500">
                        <LoaderCircle className="h-4 w-4 animate-spin" /> Looking that up...
                    </div>
                )}
                {error && <p className="text-sm text-red-600">{error}</p>}
                <div ref={bottom} />
            </div>

            <form onSubmit={onSubmit} className="flex gap-2 border-t p-3">
                <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder="Ask a question..." aria-label="Message" />
                <Button type="submit" size="icon" disabled={isLoading || !text.trim()} aria-label="Send">
                    <Send className="h-4 w-4" />
                </Button>
            </form>
        </div>
    );
}
