import ChatBubble from "./ChatBubble";
import { useEffect, useRef } from "react";

//Key is a special prop and doesnt get passed down to the component
function ChatWindow({messages, chatEndRef}){
    // useRef doesnt cause a rerender everytime it changes
    const endRef = useRef(null);

    //Basically this useEffect is getting run every time the current chat changes
    useEffect(() => {
        if(endRef.current){
            endRef.current?.scrollIntoView({ behavior: "smooth" });
        }
    }, [messages])
    //

    //The idx is needed because it tells react what to rerender as rendering the whole thing again is wasteful
    //idx is automatically passed based on the placing in the array
    return (<div className = "chat-window">
        {messages.map((msg,idx) => {
            return <ChatBubble key={idx} type={msg.type} message={msg.text} loading={msg.loading}/>
        })}
        <div ref={endRef} />
    </div>)
}

export default ChatWindow