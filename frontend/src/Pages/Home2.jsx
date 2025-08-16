import {useState, useEffect} from "react"
import "../css/Home.css"
import ChatWindow from "../Components/ChatWindow"
import { ToastContainer, toast } from 'react-toastify';

//useRef allows you to store a mutable value  which doesnt rerender the page when changed or
//its used to directly manipulate the dom

//The || symbol is used for short circuiting
function Home2(){
    //useState causes a rerender when changes. Also its required to get form data as otherwise you would have to 
    //get the value from the dom

    //This is for user input to the chatbot
    const [searchQuery, setSearchQuery] = useState(() =>{
        const savedSearchQuery = localStorage.getItem('searchQuery')
        if(savedSearchQuery){
            return savedSearchQuery
        }else{
            return ""
        }
    })
    //For current chat and for saving chat history
    const [currentChat, setCurrentChat] = useState(()=> {
        try {
            const saved = localStorage.getItem("currentChat");
            return saved ? JSON.parse(saved) : [{ type: "bot", text: "Hi! How can I help you today?", loading:false}];
        } catch {
            return [{ type: "bot", text: "Hi! How can I help you today?", loading:false}];
        }
    })
    const [chatHistory,setChatHistory] = useState(() => {
        try {
            const saved = localStorage.getItem("chatHistory");
            const parsedHistory = saved ? JSON.parse(saved) : [];
            if (parsedHistory.length === 0) {
                return [{
                    id: "default-chat",
                    messages: [{ type: "bot", text: "Hi! How can I help you today?", loading: false }],
                    name: "Chat 1"
                }]
            }
            return parsedHistory
        } catch {
            return [{
                id: "default-chat",
                messages: [{ type: "bot", text: "Hi! How can I help you today?", loading: false }],
                name: "Chat 1"
            }]
        }
    })
    //This is used for modifying existing chats
    const [currentChatId, setCurrentChatId] = useState(() =>{
        const savedCurrentChatId = localStorage.getItem('currentChatId')
        if(savedCurrentChatId && savedCurrentChatId !== "null"){
            return savedCurrentChatId
        }else{
            return "default-chat"
        }
    })
    //One is for the chatid and the other is for the user input which we use to rename
    const [renamingChatId, setRenamingChatId] = useState(null);
    const [renameInput, setRenameInput] = useState("");


    //This portion is for saving to local storage when one of the dependancy arrays changes
    //Local history can only store strings
    useEffect(() =>{
        localStorage.setItem("searchQuery",searchQuery)
    },[searchQuery])

    useEffect(() =>{
        localStorage.setItem("currentChat", JSON.stringify(currentChat))
    },[currentChat])

    useEffect(() =>{
        localStorage.setItem("chatHistory", JSON.stringify(chatHistory))
    },[chatHistory])

    useEffect(() =>{
        localStorage.setItem("currentChatId",currentChatId)
    },[currentChatId])

    //We havent used useEffect here because our side effects are managed by user actions like form submissions
    const handleSearch = async (e) =>{
        e.preventDefault()
        if(!searchQuery.trim()){
            return
        }
        let chatCounter = currentChat.length
        //Displaying the message
        const userMessage = searchQuery;
        const newMessages  =[...currentChat,{type:"user" , text:searchQuery, loading:false}]
        setCurrentChat(newMessages)
        setSearchQuery("");

        //Adding an empty bot message that we'll stream into
        const messagesWithEmptyBot = [...newMessages, { type: "bot", text: "", loading:true }];
        setCurrentChat(messagesWithEmptyBot);

        chatCounter += 2
        let accumulatedText = ''
        try{
            //Making the post request with the user message
            const response = await fetch("http://127.0.0.1:5000/chat", {
                method: "POST",
                headers: {
                "Content-Type": "application/json",
                },
                body: JSON.stringify({ message: userMessage, curChat: currentChat, chatId: currentChatId})
            }) 
            //Checking if the response is 200
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }

            //Read to process the chunks
            const reader = response.body.getReader()
            //To convert the binary to string
            const decoder = new TextDecoder()

            while (true){
                const { done, value } = await reader.read();
                if (done){
                    break
                }
                
                const piece = decoder.decode(value);
                //We are recieving it event by event but chatgpt was saying something like you could recieve 
                //2 events at once or an event split into two 
                
                if (piece.startsWith('data: ')){
                    //Used to convert a json string to a javascript object
                    //We can then access the fields of the dictionary
                    //JSON is a global object
                    const data = JSON.parse(piece.slice(6));
                    if(data.piece){
                        accumulatedText += data.piece;

                        //This is an updater function. The previous state gets passed into it
                        setCurrentChat(prev => {
                            //A shallow copy is required here because if we dont create a new reference then react may
                            //not realize that it has been changed which in turn will not trigger a rerender
                            const updated = [...prev];                               
                            updated[updated.length - 1] = { type: "bot", text: accumulatedText, loading:false };
                            return updated;
                        });
                    }
                    if (data.done){
                    //If we are updating an existing chat, we update the chat history as well
                        if (currentChatId) {
                            setChatHistory(chatHistory.map(chat =>
                                chat.id === currentChatId ? { ...chat, messages: [...newMessages, { type: "bot", text: accumulatedText, loading: false }] } : chat
                            ));
                        }
                        break
                    }
                }
            }
        }catch(error){
            console.error("Error talking to backend:", error);
            setCurrentChat([...newMessages, { type: "bot", text: "Sorry, something went wrong." }]);
        }

        //console.log(chatCounter)
        //The chat summarizer portion
        //We cannot use currentChat.length because its state is not updated yet. They get scheduled
        if (chatCounter===3){
            //console.log("Pita Bread")
            //console.log(accumulatedText)
            //This means the user has given only 1 query till now   
            try{
                const response2 = await fetch("http://127.0.0.1:5000/chatRenamer", {
                method: "POST",
                headers: {
                "Content-Type": "application/json",
                },
                body: JSON.stringify({ query: userMessage, chatbotResp: accumulatedText })
                })

                if (!response2.ok) {
                    throw new Error(`HTTP error! status: ${response2.status}`);
                }
                
                const data = await response2.json();

                //This was causing race issues
                //setRenamingChatId(currentChatId);
                //setRenameInput(data.response);
                //handleRenameChat(currentChatId)

                setChatHistory(prev => prev.map(chat => 
                        chat.id === currentChatId ? { ...chat, name: data.response.slice(6) } : chat
                ));

            }catch(error){
               console.error("Error in renaming chat:", error);
            }
        }
    }

    //This function is when you click on new chat
    const handleNewChat = (e) => {
        if (currentChat.length > 1){ 
            //console.log("Pita bread")
            //Means we modified an existing chat
            setChatHistory(chatHistory.map(chat => 
                chat.id === currentChatId ? { ...chat, messages: currentChat } : chat
            ))
            //Making a new chat and setting it up
            const newChatId = Date.now().toString();
            const newChat = {
                id: newChatId,
                messages: [{ type: "bot", text: "Hi! How can I help you today?", loading: false }],
                name: `Chat ${chatHistory.length + 1}`
            }
        
            setChatHistory([...chatHistory, newChat]);
            setCurrentChat([{ type: "bot", text: "Hi! How can I help you today?", loading: false }]);
            setCurrentChatId(newChatId);
        }else{
            toast.info("You cannot move to a new chat when your current chat is empty")
        }
        
    }

    //This function is for when you click on a previous chat
    const onSelectChat = (chat) =>{
        //This is for the autosave if we click on another chat without saving
        if (currentChatId !== chat.id) {
            if (currentChat.length > 1) {
                if (currentChatId) {
                    // Update existing chat
                    setChatHistory(prevHistory =>
                        prevHistory.map(c =>
                            c.id === currentChatId ? { ...c, messages: currentChat } : c
                        )
                    );
                }else{
                    //Creates a new chat beffore switching
                    setChatHistory(prevHistory => [
                        ...prevHistory,
                        { id: Date.now().toString(), messages: currentChat, name: `Chat ${prevHistory.length + 1}` }
                    ]);
                }
            }
        }    
        setCurrentChat(chat.messages)
        setCurrentChatId(chat.id)
    }

    const onDeleteChat = async (id) =>{
        if(id==="all"){
            try{
                const response = await fetch("http://127.0.0.1:5000/deleteChat", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({ deleteAll: true, chatId:currentChatId})
                })
                if (response.ok){
                    const defaultChat = {
                        id: "default-chat-" + Date.now(),
                        messages: [{ type: "bot", text: "Hi! How can I help you today?", loading: false }],
                        name: "Chat 1"
                    }
                    setChatHistory([defaultChat])
                    setCurrentChat(defaultChat.messages)
                    setCurrentChatId(defaultChat.id)
                    return
                }else{
                    toast.error("Failed to delete all chats")
                }
            }catch(error){
                console.error("Error deleting all chats:", error);
                toast.error("Error deleting all chats")
            }
        }

        if (chatHistory.length <= 1) {
            toast.info("You must have at least one chat!", {
                autoClose: 2000,
            })
            return
        }

        try{
            const response = await fetch("http://127.0.0.1:5000/deleteChat", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({ 
                    chatId: id 
                })
            })
            if (response.ok){
                const updatedHistory = chatHistory.filter(chat => chat.id !== id);
                setChatHistory(updatedHistory);

                // If we're deleting the currently active chat, switch to another one
                if (currentChatId === id) {
                    const nextChat = updatedHistory[0]; // Switch to the first remaining chat
                    setCurrentChat(nextChat.messages);
                    setCurrentChatId(nextChat.id);
                }
            }else{
                toast.error("Failed to delete chat files")
            }
        }catch(error){
            console.error("Error deleting chat:", error);
            toast.error("Error deleting chat")
        }
        return
    }

    //For renaming a chat
    const handleRenameChat = (id) => {
        setChatHistory(chatHistory.map(chat => 
        chat.id === id ? { ...chat, name: renameInput || chat.name } : chat
        ));
        setRenamingChatId(null); // exit rename mode
        setRenameInput("");      // reset input
    };

    //For handling the uploaded file 
    const handleFileUpload = async (e) =>{
        const file= e.target.files[0]
        if(!file){
            return
        }
        const formData = new FormData()
        formData.append('userfile', file)
        formData.append('chatId', currentChatId)  // Add chat ID to form data

        //If we upload the same file multiple times the toast notification will not show every time
        const toastId = toast.loading("Uploading file...");

        try{
            //Await can only be used for methods which return a promise. It basically waits till the promise is resolved
            //When fetch sees form data, it automatically sets the content type to multipart/form-data
            const response = await fetch("http://127.0.0.1:5000/upload", {
                method: "POST",
                body: formData,
            }) 
            const result = await response.json()

            toast.update(toastId, {
                render: "File uploaded successfully!",
                type: "success",
                isLoading: false,
                autoClose: 2000,
            });
        }catch (error){
            toast.update(toastId, {
                render: "Upload failed.",
                type: "error",
                isLoading: false,
                autoClose: 2000,
            });
        }
        e.target.value = ''
    }

    //onSelectChat and onDeleteChat work due to closures. When its called the object is gotten from the closure and 
    //passed into the function
    return (
            <div className = "home">
                <div className="sidebar">
                    <button type="button" className="newChatButton" onClick = {handleNewChat}>+ New Chat/Save Chat</button>
                    <h3>Previous Chats</h3>
                    <ul>
                        {chatHistory.map((chat) => (
                        <li key={chat.id} className={`chat-item ${currentChatId === chat.id ? "active-chat" : ""}`}>
                            {renamingChatId === chat.id ? (
                                <>
                                    <input
                                        type="text"
                                        value={renameInput}
                                        onChange={(e) => setRenameInput(e.target.value)}
                                        onKeyDown={(e) => {
                                        if (e.key === 'Enter') handleRenameChat(chat.id);
                                        if (e.key === 'Escape') setRenamingChatId(null);
                                        }}
                                        className="rename-input"
                                        autoFocus
                                    />
                                    <button onClick={() => handleRenameChat(chat.id)}>✅</button>
                                </>
                            ) : (
                                <>
                                    <span onClick={() => onSelectChat(chat)} className="chat-name">
                                        {chat.name}
                                    </span>
                                    <button className="rename-button" onClick={() => {
                                        setRenamingChatId(chat.id);
                                        setRenameInput(chat.name);
                                    }}>✏️</button>
                                    <button className="delete-button" onClick={() => onDeleteChat(chat.id)}>🗑️</button>
                                </>
                            )}
                            </li>
                        ))}
                    </ul>
                    <button className="delete-all-button" onClick={() => onDeleteChat("all")}>Delete All</button>
                    <img src="/Robot.gif" alt="Robot Assistant" className="sidebar-robot" />
                </div>
                <div className="main-chat">
                    <div className="title-with-gif">
                        <img src="/FullRobot.gif" alt="Assistant" className="title-gif" />
                        <h3 className="title-text">Chat Assistant</h3>
                    </div>
                    <ChatWindow messages={currentChat} />

                    <form className = "input-form" onSubmit={handleSearch}>
                        <textarea placeholder="Ask me anything" 
                                  className="UserInput" 
                                  value={searchQuery} 
                                  onChange={(e) => setSearchQuery(e.target.value)} 
                                  onKeyDown={(e) =>{
                                    if (e.key === 'Enter') handleSearch(e);
                                  }}
                                  rows={1}/>
                        <button type="submit" className = "inputButton">➤</button>
                        <input type="file" id="file-upload" style={{ display: "none" }} onChange={handleFileUpload}/>
                        <label htmlFor="file-upload" className="uploadButton">📎</label>
                        <button className = "clearChatButton" onClick={() =>{ 
                            if(currentChatId){
                                setChatHistory(chatHistory.map(chat => {
                                    if (chat.id===currentChatId){
                                        setCurrentChat([{ type: "bot", text: "Hi! How can I help you today? " }])
                                        return {...chat,messages:[{ type: "bot", text: "Hi! How can I help you today?" }]}
                                    }else{
                                        return chat
                                    }
                                }))
                            }else{
                                setCurrentChat([{ type: "bot", text: "Hi! How can I help you today? " }])
                            }}}>🗑️</button>
                            <ToastContainer />
                    </form>       
                </div>
            </div>)
}

export default Home2