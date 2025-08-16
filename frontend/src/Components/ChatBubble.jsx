import "../css/Chat.css"
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

function ChatBubble({type,message,loading}){
    return (<div className = {`chat-bubble ${type}`}>
        {loading ? (
                <div className="wave-loader">
                    <span></span>
                    <span></span>
                    <span></span>
                    <span></span>
                </div>
            ) : (
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {message}
                </ReactMarkdown>
            )}
    </div>)
}

export default ChatBubble